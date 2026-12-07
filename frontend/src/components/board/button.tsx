import type { ButtonHTMLAttributes } from 'react';

import { Button as ButtonPrimitive, buttonVariants } from '@/components/ui/button.tsx';
import { cn } from '@/lib/utils.ts';

type Variant = 'bordered' | 'prominent' | 'destructive' | 'glass' | 'link';

/**
 * The app's buttons, in Title Case like macOS ("Pair a Phone…"). `bordered`
 * on a panel, `prominent` the page's one primary action, `destructive`,
 * `glass` in the toolbar, `link` for a path. `small` in a row; with `href`
 * it's a link.
 */
export function Button({
  variant = 'bordered',
  small = false,
  href,
  className,
  children,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: Variant;
  small?: boolean;
  href?: string;
}) {
  const size = small ? 'small' : 'default';
  if (href !== undefined) {
    return (
      <a href={href} className={cn(buttonVariants({ variant, size }), className)}>
        {children}
      </a>
    );
  }
  return (
    <ButtonPrimitive variant={variant} size={size} className={className} {...props}>
      {children}
    </ButtonPrimitive>
  );
}
