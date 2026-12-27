/** A random id. `crypto.randomUUID` is missing on plain HTTP pages, except on localhost. */
export const uid = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");
