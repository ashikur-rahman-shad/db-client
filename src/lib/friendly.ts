/** "order_items" as "order items". For display only: queries, copying and confirmations use the real name. */
export const friendlyName = (name: string) => (/[^_]/.test(name) ? name.replace(/_+/g, " ") : name);
