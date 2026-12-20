# Getting Started

hypx is in early development. There is no published package yet.

## Development

```sh
pnpm install
pnpm dev
```

Code samples are type-checked by twoslash during the build. Use `// ---cut---` to hide setup lines. Hover the variable below:

```ts
// ---cut---
declare function hypx(name: string): string

const message = hypx('hypx')
//    ^?
console.log(message)
```
