// The Kubernetes manifests' contract (platforms/kubernetes/): plain
// manifests anyone can `kubectl apply -k` on any cluster, with nothing of one
// cluster's in them. lint:infra checks them against Kubernetes' schemas
// (kubeconform); this checks what they must say. ci.spec.ts has ci.yml's
// half, build.spec.ts build.yml's. The image's Dockerfile is
// platforms/docker/Dockerfile.
//
// Each file is parsed with a schema of just the fields checked here, so a
// field that's missing or renamed fails with its path.
import { readdirSync } from 'node:fs';

import { z } from 'zod';

import { APP, documents, parse, read } from './manifests.js';

const DIR = 'platforms/kubernetes';

const Probe = z.object({ httpGet: z.object({ path: z.string(), port: z.string() }) });

const Env = z.array(
  z.object({
    name: z.string(),
    value: z.string().optional(),
    valueFrom: z
      .object({ secretKeyRef: z.object({ name: z.string(), key: z.string() }).optional() })
      .optional(),
  }),
);

const Deployment = z.object({
  kind: z.literal('Deployment'),
  spec: z.object({
    strategy: z.object({
      type: z.string(),
      rollingUpdate: z.object({ maxUnavailable: z.number(), maxSurge: z.number() }),
    }),
    template: z.object({
      metadata: z.object({ labels: z.record(z.string(), z.string()) }),
      // Loose: the test below checks what isn't there.
      spec: z.looseObject({
        terminationGracePeriodSeconds: z.number(),
        securityContext: z.object({
          runAsNonRoot: z.boolean(),
          runAsUser: z.number(),
          runAsGroup: z.number(),
          seccompProfile: z.object({ type: z.string() }),
        }),
        containers: z.array(
          z.object({
            image: z.string(),
            ports: z.array(z.object({ name: z.string(), containerPort: z.number() })),
            startupProbe: Probe,
            readinessProbe: Probe,
            livenessProbe: Probe,
            securityContext: z.object({
              allowPrivilegeEscalation: z.boolean(),
              readOnlyRootFilesystem: z.boolean(),
              capabilities: z.object({ drop: z.array(z.string()) }),
            }),
            env: Env,
          }),
        ),
      }),
    }),
  }),
});

const Service = z.object({
  kind: z.literal('Service'),
  metadata: z.object({ name: z.string() }),
  spec: z.object({
    selector: z.record(z.string(), z.string()),
    ports: z.array(z.object({ port: z.number(), targetPort: z.union([z.string(), z.number()]) })),
  }),
});

const StatefulSet = z.object({
  kind: z.literal('StatefulSet'),
  metadata: z.object({ name: z.string() }),
  spec: z.object({
    serviceName: z.string(),
    template: z.object({
      metadata: z.object({ labels: z.record(z.string(), z.string()) }),
      spec: z.object({
        containers: z.array(z.object({ image: z.string(), env: Env })),
      }),
    }),
  }),
});

const Kustomization = z.object({
  namespace: z.string(),
  resources: z.array(z.string()),
});

const kustomization = parse(`${DIR}/kustomization.yaml`, Kustomization);
const all = kustomization.resources.flatMap((file) =>
  documents(`${DIR}/${file}`).map((doc) => ({ file, doc })),
);
const deployment = parse(`${DIR}/deployment.yaml`, Deployment);
const pod = deployment.spec.template.spec;
const [container] = pod.containers;
const env = container?.env ?? [];
const names = env.map((variable) => variable.name);
const envValue = (name: string): string | undefined =>
  env.find((variable) => variable.name === name)?.value;
const services = all.flatMap(({ doc }) => {
  const service = Service.safeParse(doc);
  return service.success ? [service.data] : [];
});
const postgres = StatefulSet.parse(
  all.map(({ doc }) => doc).find((doc) => StatefulSet.safeParse(doc).success),
);
const [db] = postgres.spec.template.spec.containers;
const dbImage = db?.image ?? '';
const [, dbMajor = ''] = dbImage.split(/[:-]/u);
const manifests = readdirSync(new URL(`../${DIR}`, import.meta.url)).filter((file) =>
  /^(?!kustomization\.yaml$).+\.yaml$/u.test(file),
);

describe('platforms/kubernetes/', () => {
  it('lists every manifest in its kustomization, and nothing else, into one namespace', () => {
    expect(kustomization.resources.toSorted()).toEqual(manifests.toSorted());
    expect(kustomization.namespace).toBe(APP);
  });

  it('needs no operator or CRD: only Kubernetes’ own kinds', () => {
    const kinds = all.map(({ doc }) =>
      z.object({ apiVersion: z.string(), kind: z.string() }).parse(doc),
    );
    for (const { apiVersion, kind } of kinds) {
      expect(['v1', 'apps/v1']).toContain(apiVersion);
      expect(['Deployment', 'Service', 'StatefulSet']).toContain(kind);
    }
    expect(kinds.map(({ kind }) => kind).toSorted()).toEqual([
      'Deployment',
      'Service',
      'Service',
      'StatefulSet',
    ]);
  });

  it('has nothing of one cluster’s: no Ingress, node, pull secret, host or collector', () => {
    expect(pod).not.toHaveProperty('nodeSelector');
    expect(pod).not.toHaveProperty('tolerations');
    expect(pod).not.toHaveProperty('imagePullSecrets');
    expect(names.filter((name) => name.startsWith('OTEL_'))).toEqual([]);
    for (const file of kustomization.resources) {
      expect(read(`${DIR}/${file}`)).not.toMatch(/dalejsalter|homelab|\$imagepolicy/iu);
    }
  });

  it('runs the published image, latest unless pinned', () => {
    expect(container?.image).toBe('ghcr.io/deplane-me/deplane:latest');
  });

  it('connects to its own Postgres with the password from the Secret `deplane-db`', () => {
    // $(DB_PASSWORD) only expands if it comes first.
    expect(names.indexOf('DB_PASSWORD')).toBeGreaterThan(-1);
    expect(names.indexOf('DB_PASSWORD')).toBeLessThan(names.indexOf('DATABASE_URL'));
    const password = env.find((variable) => variable.name === 'DB_PASSWORD');
    expect(password?.valueFrom?.secretKeyRef).toEqual({ name: 'deplane-db', key: 'password' });
    expect(envValue('DATABASE_URL')).toBe(
      `postgres://app:$(DB_PASSWORD)@${postgres.metadata.name}:5432/app`,
    );
    // The StatefulSet makes `app` with the same Secret, behind a Service of
    // its name that selects it.
    const dbPassword = db?.env.find((variable) => variable.name === 'POSTGRES_PASSWORD');
    expect(dbPassword?.valueFrom?.secretKeyRef).toEqual({ name: 'deplane-db', key: 'password' });
    const dbService = services.find((service) => service.metadata.name === postgres.metadata.name);
    expect(dbService?.spec.selector).toEqual(postgres.spec.template.metadata.labels);
    expect(postgres.spec.serviceName).toBe(postgres.metadata.name);
  });

  it('runs the Postgres major version compose.yaml does', () => {
    expect(dbImage).toMatch(/^postgres:\d+-alpine$/u);
    expect(read('platforms/docker/compose.yaml')).toContain(`image: postgres:${dbMajor}-`);
  });

  // 3375 is the backend's default (backend/src/env.ts) and the image's
  // EXPOSE. PORT is set too, so it listens where the probes and the Service
  // look whatever the image's default.
  it('listens on 3375, as PORT says, where the image and the Service say', () => {
    expect(envValue('PORT')).toBe('3375');
    expect(container?.ports).toEqual([{ name: 'http', containerPort: 3375 }]);
    expect(read('platforms/docker/Dockerfile')).toMatch(/^EXPOSE 3375$/mu);
    const app = services.find((service) => service.metadata.name === APP);
    expect(app?.spec.selector).toEqual(deployment.spec.template.metadata.labels);
    expect(app?.spec.ports).toEqual([expect.objectContaining({ targetPort: 'http' })]);
  });

  it('is started, ready and alive when /health says so', () => {
    expect(container?.startupProbe.httpGet.path).toBe('/health');
    expect(container?.readinessProbe.httpGet.path).toBe('/health');
    expect(container?.livenessProbe.httpGet.path).toBe('/health');
    expect(read('backend/src/app.controller.ts')).toContain("@Get('health')");
  });

  it('starts the new pod before stopping the old one', () => {
    expect(deployment.spec.strategy).toEqual({
      type: 'RollingUpdate',
      rollingUpdate: { maxUnavailable: 0, maxSurge: 1 },
    });
    expect(pod.terminationGracePeriodSeconds).toBeGreaterThan(0);
  });

  it('runs with least privilege: not root, read-only, no capabilities', () => {
    expect(pod.securityContext).toEqual({
      runAsNonRoot: true,
      runAsUser: 65532,
      runAsGroup: 65532,
      seccompProfile: { type: 'RuntimeDefault' },
    });
    expect(container?.securityContext).toEqual({
      allowPrivilegeEscalation: false,
      readOnlyRootFilesystem: true,
      capabilities: { drop: ['ALL'] },
    });
    // The same user the image runs as, by number, as runAsNonRoot needs.
    expect(read('platforms/docker/Dockerfile').split('\n')).toContain('USER 65532:65532');
  });
});

describe('the image', () => {
  it('loads tracing before the app, as ESM needs', () => {
    // The distroless image's entrypoint is node, so CMD is its arguments.
    expect(read('platforms/docker/Dockerfile').split('\n')).toContain(
      'CMD ["--import", "./dist/tracing.js", "dist/main.js"]',
    );
    expect(read('backend/src/main.ts')).not.toContain("import './tracing");
  });
});
