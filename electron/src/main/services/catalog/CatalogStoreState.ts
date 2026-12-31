// The durable active-catalog state record shape shared by the store and its state-file parser.

export interface ActiveCatalogState {
  schemaVersion: number;
  activeGeneration: string;
  pendingRestartGeneration?: string;
}
