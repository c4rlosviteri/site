declare namespace App {
  interface Locals {
    /** The signed-in owner's Google address, or null outside a session. */
    owner: string | null;
  }
}
