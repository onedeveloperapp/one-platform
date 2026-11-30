import manifest from "../../../extension/manifest.json";

/**
 * The version of the lawyer's extension ONE hands out now: the one its build packs into `/extensao/one-extensao.zip`
 * (`extension/manifest.json`), told to an extension below the least version ONE gives work to (0317), and on the
 * lawyer's settings beside the version of theirs.
 */
export const EXTENSION_CURRENT: string = manifest.version;
