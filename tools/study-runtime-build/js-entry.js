import variant from '@jitl/quickjs-singlefile-mjs-release-sync'
import {newQuickJSWASMModuleFromVariant} from 'quickjs-emscripten-core'
export const createEngine=()=>newQuickJSWASMModuleFromVariant(variant)
