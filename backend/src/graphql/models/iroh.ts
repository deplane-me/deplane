import { Field, Int, ObjectType } from '@nestjs/graphql';

// Iroh (added; IROH-CONTRACT.md, not the app's CONTRACT.md): whether the
// backend answers over Iroh, its endpoint id, and how the phones connected
// now reach it (direct or through a relay), for whatever shows the server's
// status (the Mac app's menu). The app gets the ticket from pairing links
// and serverInfo.routes.

@ObjectType({ description: 'The Iroh connections open now, by the path each is on.' })
export class IrohConnections {
  @Field(() => Int, { description: 'Straight to this server (hole-punched, or on the LAN).' })
  direct: number;

  @Field(() => Int, {
    description: 'Through a relay, as each starts until a direct path is found.',
  })
  relay: number;
}

@ObjectType({ description: 'Whether the backend answers over Iroh, and how to reach it there.' })
export class IrohInfo {
  @Field({ description: 'IROH=on, and the endpoint bound.' })
  enabled: boolean;

  @Field(() => String, { nullable: true, description: 'The endpoint id (hex); null when off.' })
  endpointId: string | null;

  @Field(() => IrohConnections, {
    description: 'Added: the connections open now, direct and relayed; zeros with IROH=off.',
  })
  connections: IrohConnections;
}
