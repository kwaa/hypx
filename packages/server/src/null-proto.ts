// Fast-mode null-prototype object constructor (inspired by `null-prototype-object`):
// `new NullProtoObj()` allocates in V8 fast-properties mode instead of dictionary mode.
export interface NullProtoConstructor {
  new<T = Record<string, unknown>>(): T
}

export const NullProtoObj: NullProtoConstructor = ((): NullProtoConstructor => {
  class NullProto {}
  Object.setPrototypeOf(NullProto.prototype, null)
  Object.freeze(NullProto.prototype)
  return NullProto as NullProtoConstructor
})()
