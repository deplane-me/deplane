import { Button as ButtonPrimitive } from '@base-ui/react/button';
import { cva, type VariantProps } from 'class-variance-authority';

import { cn } from '@/lib/utils.ts';

// shadcn's button (Base UI), with the Board's variants: macOS's button
// styles (platforms/macos/DESIGN.md, rule 9) on the tokens.
const buttonVariants = cva(
  'inline-flex shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-control border font-sans text-body font-medium whitespace-nowrap no-underline select-none hover:brightness-110 disabled:cursor-default disabled:opacity-50 disabled:hover:brightness-100 data-disabled:cursor-default data-disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        bordered: 'border-line bg-raised text-text',
        prominent: 'border-transparent bg-accent font-semibold text-on-accent',
        destructive: 'border-line bg-transparent text-red',
        glass: 'border-glass-line bg-field text-text',
        link: 'h-auto border-0 bg-transparent p-0 text-sky hover:underline',
      },
      size: {
        default: 'h-8 px-3.5',
        small: 'h-7 rounded-row px-3 text-note',
      },
    },
    compoundVariants: [{ variant: 'link', className: 'h-auto px-0' }],
    defaultVariants: { variant: 'bordered', size: 'default' },
  },
);

function Button({
  className,
  variant,
  size,
  ...props
}: ButtonPrimitive.Props & VariantProps<typeof buttonVariants>) {
  return (
    <ButtonPrimitive
      data-slot="button"
      className={cn(buttonVariants({ variant, size }), className)}
      {...props}
    />
  );
}

export { Button, buttonVariants };
