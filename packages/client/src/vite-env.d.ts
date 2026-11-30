/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Public OAuth 2.0 client ID (Web application) for Google Calendar; unset turns calendar connection off. */
  readonly VITE_GOOGLE_CLIENT_ID?: string;
}
