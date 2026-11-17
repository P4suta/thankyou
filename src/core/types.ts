declare const brand: unique symbol;

/** A nominal wrapper that keeps two structurally equal primitives apart. */
export type Brand<T, Name extends string> = T & { readonly [brand]: Name };
