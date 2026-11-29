import type { ButtonHTMLAttributes, CSSProperties, ReactNode } from "react";
import type { IconName } from "../forge/ui.ts";
import { iconUrl } from "./art.ts";

export function Icon({ name, size = 16, className = "" }: { name: IconName; size?: number; className?: string }) {
  return <img src={iconUrl(name)} alt="" width={size} height={size} className={`pixel inline-block shrink-0 ${className}`} style={{ width: `calc(${size / 16} * 16 * var(--px) / 2)`, height: `calc(${size / 16} * 16 * var(--px) / 2)` }} />;
}

export function Panel({
  style = "parchment",
  className = "",
  children,
  css,
  title,
  onClose,
  icon,
}: {
  style?: "parchment" | "wood" | "dark" | "spirit";
  className?: string;
  children: ReactNode;
  css?: CSSProperties;
  title?: ReactNode;
  onClose?: () => void;
  icon?: IconName;
}) {
  return (
    <div className={`frame frame-${style} ${className}`} style={css} role={title ? "dialog" : undefined} aria-label={typeof title === "string" ? title : undefined}>
      {title !== undefined && (
        <div className="mb-2 flex items-center gap-2">
          {icon && <Icon name={icon} size={20} />}
          <h2 className={`flex-1 text-[22px] font-bold leading-none ${style === "wood" || style === "dark" ? "ink-text text-glint" : "text-ink"}`}>{title}</h2>
          {onClose && (
            <button className="btn btn-wood h-8 w-8 !p-0" onClick={onClose} aria-label="Close">
              <span className="text-[14px] text-glint">✕</span>
            </button>
          )}
        </div>
      )}
      {children}
    </div>
  );
}

export function Btn({
  tone = "wood",
  className = "",
  children,
  hint,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { tone?: "wood" | "crimson" | "spirit" | "moss"; hint?: string }) {
  return (
    <button className={`btn btn-${tone} h-10 text-[15px] ${className}`} {...rest}>
      <span className="ink-text-sm whitespace-nowrap">
        {children}
        {hint && <kbd className="ml-2 rounded-none bg-ink/40 px-1 font-pixel text-[10px] text-parch-100">{hint}</kbd>}
      </span>
    </button>
  );
}

export function Scroll({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <div className={`scroll-banner ${className}`}>
      <div className="l" />
      <div className="m">{children}</div>
      <div className="r" />
    </div>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="inline-block min-w-[22px] border-2 border-ink bg-parch-100 px-1 text-center font-pixel text-[11px] leading-[18px] text-ink shadow-[0_2px_0_#6e5236]">{children}</kbd>;
}

export function Label({ children }: { children: ReactNode }) {
  return <div className="font-pixel text-[10px] uppercase tracking-wider text-parch-700">{children}</div>;
}
