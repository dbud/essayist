declare module "virtual:client-entries" {
  export interface ClientEntry {
    readonly url: string;
    /** URLs of the direct and indirect static imports. */
    readonly imports: readonly string[];
  }

  /** The script of each page, and the `styles`, by name. */
  const entries: Readonly<Record<string, ClientEntry | undefined>>;
  export default entries;
}
