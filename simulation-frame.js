/* Display-only frame; the worker's world and checkpoint stay inside its authority. */
globalThis.NumoriSimulationFrame = (() => {
    const { ByteBuffer, createValueCodec } = NumoriGameKit;
    const frameBytes = 2 * 1024 * 1024;
    const headerBytes = Uint32Array.BYTES_PER_ELEMENT;
    const codec = createValueCodec({
        format: 'binary',
        maxBytes: frameBytes - headerBytes,
        omitUndefined: true,
    });
    const output = new ByteBuffer();

    function write(slot, frame) {
        codec.encodeInto(frame, output.reset());
        const view = new DataView(slot.buffer, slot.byteOffset, headerBytes);
        view.setUint32(0, output.length, true);
        slot.set(output.view(), headerBytes);
    }

    function read(slot) {
        const view = new DataView(slot.buffer, slot.byteOffset, headerBytes);
        const size = view.getUint32(0, true);
        if (!size || size > slot.length - headerBytes)
            throw new RangeError('Invalid display frame size');
        return codec.decode(slot.subarray(headerBytes, headerBytes + size));
    }

    return Object.freeze({ frameBytes, read, write });
})();
