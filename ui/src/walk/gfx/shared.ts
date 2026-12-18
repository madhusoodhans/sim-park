/* uniforms shared by the patched materials (windows, wind). Written once per frame / render by the components that own them. */
export const win = { lit: { value: 0 } };               // 0 by day .. 0.7 at night: share of window panes with the lights on
export const wind = { t: { value: 0 } };                // seconds, advanced by Furniture (trees)
