'use strict';
// barcode reader: zxing-wasm (MIT) / zxing-cpp (Apache 2.0), stored inside the app so it works without internet
const loadReader = async () => { await ZXingWASM.prepareZXingModule({ overrides: { locateFile: (f) => (f.endsWith('.wasm') ? 'zxing_reader.wasm' : f) }, fireImmediately: true }); return ZXingWASM; };
