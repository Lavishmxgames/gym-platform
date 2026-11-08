import type { ButtonHTMLAttributes, ReactNode } from "react";
import { Link } from "@/i18n/navigation";

export type ButtonVariant = "primary" | "accent" | "secondary" | "outline" | "danger";
export type ButtonSize = "md" | "lg";

// Every control is at least 44 px tall, the app wide touch target rule of docs/accessibility.md
const base = "inline-flex min-h-11 items-center justify-center rounded-full px-6 text-center font-semibold no-underline transition-colors";

const variants: Record<ButtonVariant, string> = {
  // Filled, for light surfaces: surface on royal 9.71 to 1
  primary: "bg-primary text-on-primary hover:bg-navy hover:text-surface",
  // Filled, for dark surfaces: ink on sky 7.90 to 1
  accent: "bg-accent text-on-accent hover:bg-surface hover:text-ink",
  // Outlined, for light surfaces: royal on stone 8.31 to 1
  secondary: "border-2 border-royal text-royal hover:bg-royal hover:text-surface",
  // Outlined, for dark surfaces: surface on navy 15.07 to 1
  outline: "border-2 border-surface text-surface hover:bg-surface hover:text-navy",
  // Outlined, for a destructive confirmation on light surfaces: danger on surface and on stone above 4.5 to 1
  danger: "border-2 border-danger text-danger hover:bg-danger hover:text-surface",
};

const sizes: Record<ButtonSize, string> = {
  md: "text-base",
  lg: "h-14 px-8 text-lg",
};

type Common = { variant?: ButtonVariant; size?: ButtonSize; className?: string; children: ReactNode };
type AsLink = Common & { href: string } & { type?: never };
type AsButton = Common & { href?: undefined } & Pick<ButtonHTMLAttributes<HTMLButtonElement>, "type" | "disabled" | "onClick" | "name" | "value" | "form" | "autoFocus" | "aria-label" | "aria-describedby">;

/**
 * A button that can be a link. A `href` that starts with `/` is a route of the app (locale aware), one that starts with
 * `#` is an anchor of the same page, anything else is a real button element.
 */
export function Button(props: AsLink | AsButton) {
  const { variant = "primary", size = "md", className = "", children } = props;
  if (props.href === undefined) {
    const { type = "button", disabled, onClick, name, value, form, autoFocus } = props;
    return (
      <button
        type={type}
        disabled={disabled}
        onClick={onClick}
        name={name}
        value={value}
        form={form}
        autoFocus={autoFocus}
        aria-label={props["aria-label"]}
        aria-describedby={props["aria-describedby"]}
        className={`${base} ${variants[variant]} ${sizes[size]} ${className}`}>
        {children}
      </button>
    );
  }
  if (props.href.startsWith("#")) {
    return (
      <a href={props.href} className={`${base} ${variants[variant]} ${sizes[size]} ${className}`}>
        {children}
      </a>
    );
  }
  return (
    <Link href={props.href} className={`${base} ${variants[variant]} ${sizes[size]} ${className}`}>
      {children}
    </Link>
  );
}
