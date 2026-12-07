import { OpenInDeplane } from '@/components/pairing.tsx';
import { useOnPhone } from '@/lib/use-on-phone.ts';
import { codeOf, pairingLinkFor } from '@/model/pairing-link.ts';

/**
 * The Sign in page's way out on a phone: the pairing link pasted there,
 * handed to the Deplane app (Open in Deplane) instead of signing this
 * browser in. Nothing on a computer, or until there's a code.
 */
export function GiveToApp({ given }: { given: string }) {
  const phone = useOnPhone();
  if (!phone || codeOf(given) === '') {
    return null;
  }
  return (
    <OpenInDeplane
      link={pairingLinkFor(given, globalThis.location.origin)}
      phone
      hint="On the iPhone to pair? Give the link to the app instead of this browser."
      className="items-start text-left"
    />
  );
}
