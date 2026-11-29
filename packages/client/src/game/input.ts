/** Keyboard state for movement. UI shortcuts are handled by the React layer. */
export class Input {
  private keys = new Set<string>();
  enabled = true;

  constructor() {
    window.addEventListener("keydown", (e) => {
      if (isTyping(e)) return;
      this.keys.add(e.key.toLowerCase());
    });
    window.addEventListener("keyup", (e) => this.keys.delete(e.key.toLowerCase()));
    window.addEventListener("blur", () => this.keys.clear());
  }

  held(...names: string[]): boolean {
    if (!this.enabled) return false;
    return names.some((n) => this.keys.has(n));
  }

  get left(): boolean {
    return this.held("a", "arrowleft");
  }
  get right(): boolean {
    return this.held("d", "arrowright");
  }
  get up(): boolean {
    return this.held("w", "arrowup");
  }
  get down(): boolean {
    return this.held("s", "arrowdown");
  }
}

export function isTyping(e: KeyboardEvent): boolean {
  const t = e.target as HTMLElement | null;
  return !!t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable);
}
