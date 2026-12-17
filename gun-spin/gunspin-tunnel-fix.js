/*
 * Gun Spin — high-speed "ground drops out from under me" fix (runtime data patch).
 *
 * Gun Spin (Unity 2019.2.2f1, Miniplay) ships with the Unity default
 * TimeManager.fixedDeltaTime = 0.02 s (50 Hz physics). After the gun spins
 * up, the player rigidbody moves so fast that in one 0.02 s physics step it
 * travels clean through the ground collider (tunnelling) — the ground
 * appears to "drop out". Below the ground it falls forever.
 *
 * This script patches the value at load time, in the browser:
 *   fixedDeltaTime 0.02 s -> 0.005 s (200 Hz, 4x finer physics steps),
 * so the velocity needed to tunnel is ~4x higher. maximumDeltaTime (0.1 s)
 * is left untouched: it caps catch-up to <= 20 fixed steps per frame and
 * stops the engine swallowing a huge delta on a frame hitch.
 *
 * How it works
 * ------------
 * UnityLoader always funnels every downloaded build file through
 * UnityLoader.Compression.decompress() — including responses served from
 * its IndexedDB cache — before the data is processed. This script wraps
 * that function. When it sees the game's data container
 * ("UnityWebData1.0..."), it:
 *   1. parses the container and extracts the "data.unity3d" UnityFS bundle;
 *   2. decompresses only the blocks covering "globalgamemanagers"
 *      (the first 128 KB block — the 605 MB stream is never fully inflated);
 *   3. finds the unique TimeManager signature
 *      <0.02f, 0.1f, 1.0f, 0.03f> (16 bytes, verified unique in this build)
 *      and changes the fixedDeltaTime float 0.02 -> 0.005 (one byte);
 *   4. re-serialises the bundle (touched block stored uncompressed, all
 *      other blocks byte-identical) and rebuilds the outer container.
 *
 * Everything else (wasm, framework, other games) passes through untouched.
 * If ANY check fails, the original bytes are served unchanged — the game
 * runs exactly as before, just unfixed. The script never breaks the game.
 *
 * Load it AFTER UnityLoader.js and BEFORE UnityLoader.instantiate(...) —
 * see index.html in this folder.
 */
(function () {
  "use strict";

  var CONTAINER_SIG = "UnityWebData1.0\u0000"; // 16 bytes
  var BUNDLE_SIG = "UnityFS\u0000";            // 8 bytes

  // TimeManager (Unity 2019.2) serialises 4 little-endian floats:
  //   fixedDeltaTime=0.02, maximumDeltaTime=0.1, timeScale=1.0,
  //   maximumParticleDeltaTime=0.03
  var TM_PATTERN = [
    0x0A, 0xD7, 0xA3, 0x3C,  // 0.02f
    0xCD, 0xCC, 0xCC, 0x3D,  // 0.10f
    0x00, 0x00, 0x80, 0x3F,  // 1.00f
    0x8F, 0xC2, 0xF5, 0x3C   // 0.03f
  ];
  // 0.005f little-endian differs from 0.02f only in the last byte (0x3C -> 0x3B).
  var PATCH_BYTE = 0x3B;
  var PATCH_OFFSET_IN_PATTERN = 3;

  /* ------------------------------------------------------------------ */
  /* LZ4 block decompression (standard LZ4 block format).               */
  /* ------------------------------------------------------------------ */
  function lz4BlockDecompress(src, dstLen) {
    var dst = new Uint8Array(dstLen);
    var s = 0, d = 0, sLen = src.length;
    while (s < sLen) {
      var token = src[s++];
      var litLen = token >> 4;
      if (litLen === 15) {
        var add;
        do { add = src[s++]; litLen += add; } while (add === 255 && s < sLen);
      }
      if (s + litLen > sLen || d + litLen > dstLen) {
        throw new Error("lz4: literal overflow");
      }
      for (var i = 0; i < litLen; i++) dst[d + i] = src[s + i];
      s += litLen;
      d += litLen;
      if (s === sLen) break; // last sequence has no match
      if (s + 2 > sLen) throw new Error("lz4: truncated match offset");
      var offset = src[s] | (src[s + 1] << 8);
      s += 2;
      if (offset === 0 || offset > d) throw new Error("lz4: bad match offset");
      var matchLen = token & 15;
      if (matchLen === 15) {
        var add2;
        do { add2 = src[s++]; matchLen += add2; } while (add2 === 255 && s < sLen);
      }
      matchLen += 4;
      if (d + matchLen > dstLen) throw new Error("lz4: match overflow");
      var m = d - offset;
      for (var j = 0; j < matchLen; j++) dst[d + j] = dst[m + j];
      d += matchLen;
    }
    if (d !== dstLen) {
      throw new Error("lz4: size mismatch " + d + " != " + dstLen);
    }
    return dst;
  }

  /* ------------------------------------------------------------------ */
  /* Little / big endian readers.                                        */
  /* ------------------------------------------------------------------ */
  function rdU32LE(b, o) {
    return (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
  }
  function wrU32LE(b, o, v) {
    b[o] = v & 0xFF; b[o + 1] = (v >>> 8) & 0xFF;
    b[o + 2] = (v >>> 16) & 0xFF; b[o + 3] = (v >>> 24) & 0xFF;
  }
  function rdU32BE(b, o) {
    return ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
  }
  function wrU32BE(b, o, v) {
    b[o] = (v >>> 24) & 0xFF; b[o + 1] = (v >>> 16) & 0xFF;
    b[o + 2] = (v >>> 8) & 0xFF; b[o + 3] = v & 0xFF;
  }
  function rdU16BE(b, o) {
    return (b[o] << 8) | b[o + 1];
  }
  function wrU16BE(b, o, v) {
    b[o] = (v >>> 8) & 0xFF; b[o + 1] = v & 0xFF;
  }
  function matches(b, o, str) {
    for (var i = 0; i < str.length; i++) {
      if (b[o + i] !== str.charCodeAt(i)) return false;
    }
    return true;
  }
  function readCStr(b, o) {
    var e = o;
    while (e < b.length && b[e] !== 0) e++;
    var s = "";
    for (var i = o; i < e; i++) s += String.fromCharCode(b[i]);
    return { str: s, end: e + 1 };
  }

  /* ------------------------------------------------------------------ */
  /* Outer UnityWebData1.0 container (little endian).                    */
  /* Returns { entries: [{name, offset, size, data:Uint8Array}],         */
  /*           tableEnd } or null if this is not the expected file.      */
  /* ------------------------------------------------------------------ */
  function parseContainer(u8) {
    if (u8.length < 24 || !matches(u8, 0, CONTAINER_SIG)) return null;
    var tableEnd = rdU32LE(u8, 16);
    if (tableEnd <= 20 || tableEnd > u8.length) {
      throw new Error("container: bad table end");
    }
    var off = 20;
    var entries = [];
    while (off < tableEnd) {
      if (off + 12 > tableEnd) throw new Error("container: truncated table");
      var eOff = rdU32LE(u8, off);
      var eSize = rdU32LE(u8, off + 4);
      var nLen = rdU32LE(u8, off + 8);
      off += 12;
      if (off + nLen > tableEnd) throw new Error("container: truncated name");
      var name = "";
      for (var i = 0; i < nLen; i++) name += String.fromCharCode(u8[off + i]);
      off += nLen;
      if (eOff + eSize > u8.length) throw new Error("container: entry out of range");
      entries.push({ name: name, offset: eOff, size: eSize, data: u8.subarray(eOff, eOff + eSize) });
    }
    if (off !== tableEnd) throw new Error("container: table size mismatch");
    // sanity: entries must be packed contiguously, first starts at tableEnd
    var cur = tableEnd;
    for (var k = 0; k < entries.length; k++) {
      if (entries[k].offset !== cur) throw new Error("container: gaps in data region");
      cur += entries[k].size;
    }
    if (cur !== u8.length) throw new Error("container: trailing bytes");
    return { entries: entries, tableEnd: tableEnd };
  }

  function rebuildContainer(entries, tableEnd) {
    // table layout identical to original (same names, same order)
    var tableSize = tableEnd - 20;
    var table = new Uint8Array(tableSize);
    var t = 0;
    var cursor = tableEnd;
    var blobs = [];
    for (var k = 0; k < entries.length; k++) {
      var e = entries[k];
      wrU32LE(table, t, cursor);
      wrU32LE(table, t + 4, e.size);
      wrU32LE(table, t + 8, e.name.length);
      t += 12;
      for (var i = 0; i < e.name.length; i++) table[t + i] = e.name.charCodeAt(i);
      t += e.name.length;
      blobs.push(e.data);
      cursor += e.size;
    }
    if (t !== tableSize) throw new Error("container: table rebuild mismatch");
    var out = new Uint8Array(cursor);
    out.set(table, 20);
    var p = tableEnd;
    for (var j = 0; j < blobs.length; j++) {
      out.set(blobs[j], p);
      p += blobs[j].length;
    }
    for (var c = 0; c < 16; c++) out[c] = CONTAINER_SIG.charCodeAt(c);
    wrU32LE(out, 16, tableEnd);
    return out;
  }

  /* ------------------------------------------------------------------ */
  /* Inner UnityFS bundle patch (big endian).                            */
  /* Returns the patched bundle, or null if nothing to do.               */
  /* ------------------------------------------------------------------ */
  function patchBundle(b) {
    if (!matches(b, 0, BUNDLE_SIG)) return null;

    var o = 8;
    var version = rdU32BE(b, o) | 0; o += 4;
    var r1 = readCStr(b, o); o = r1.end;
    var r2 = readCStr(b, o); o = r2.end;
    var sizeHi = rdU32BE(b, o), sizeLo = rdU32BE(b, o + 4); o += 8;
    var cbis = rdU32BE(b, o); o += 4;
    var ubis = rdU32BE(b, o); o += 4;
    var flags = rdU32BE(b, o); o += 4;
    var headerLen = o;
    if (cbis <= 0 || ubis <= 0 || headerLen + cbis > b.length) {
      throw new Error("bundle: bad header");
    }

    var compType = flags & 0x3F;
    var blocksInfo;
    if (compType === 0) {
      blocksInfo = b.subarray(headerLen, headerLen + cbis);
    } else if (compType === 2 || compType === 3) { // LZ4 / LZ4HC
      blocksInfo = lz4BlockDecompress(b.subarray(headerLen, headerLen + cbis), ubis);
    } else {
      throw new Error("bundle: unsupported blocksInfo compression " + compType);
    }

    // parse blocksInfo
    var p = 16; // 16-byte uncompressed data hash
    var nBlocks = rdU32BE(blocksInfo, p) | 0; p += 4;
    if (nBlocks <= 0 || nBlocks > 100000) throw new Error("bundle: bad block count");
    var blocks = [];
    for (var i = 0; i < nBlocks; i++) {
      var usz = rdU32BE(blocksInfo, p);
      var csz = rdU32BE(blocksInfo, p + 4);
      var fl = rdU16BE(blocksInfo, p + 8);
      p += 10;
      blocks.push({ usz: usz, csz: csz, fl: fl });
    }
    var nNodes = rdU32BE(blocksInfo, p) | 0; p += 4;
    if (nNodes <= 0 || nNodes > 10000) throw new Error("bundle: bad node count");
    var nodes = [];
    for (var n = 0; n < nNodes; n++) {
      var nOffHi = rdU32BE(blocksInfo, p), nOffLo = rdU32BE(blocksInfo, p + 4);
      var nSzHi = rdU32BE(blocksInfo, p + 8), nSzLo = rdU32BE(blocksInfo, p + 12);
      var nFl = rdU32BE(blocksInfo, p + 16);
      p += 20;
      var rr = readCStr(blocksInfo, p); p = rr.end;
      nodes.push({ name: rr.str, off: nOffHi * 4294967296 + nOffLo, size: nSzHi * 4294967296 + nSzLo, fl: nFl });
    }
    if (p !== blocksInfo.length) throw new Error("bundle: blocksInfo size mismatch");

    // the TimeManager lives in globalgamemanagers (node 0)
    var ggm = null;
    for (var q = 0; q < nodes.length; q++) {
      if (nodes[q].name === "globalgamemanagers") { ggm = nodes[q]; break; }
    }
    if (!ggm || ggm.off !== 0 || ggm.size <= 0 || ggm.size > 0x2000000) {
      throw new Error("bundle: globalgamemanagers node not usable");
    }

    // decompress the blocks covering globalgamemanagers
    var blobStart = headerLen + cbis;
    var covered = [];      // indices of blocks covering [0, ggm.size)
    var stream = [];       // their decompressed bytes, concatenated
    var cov = 0, pos = blobStart;
    for (var bi = 0; bi < blocks.length; bi++) {
      var blk = blocks[bi];
      if (cov < ggm.size) {
        var chunk = b.subarray(pos, pos + blk.csz);
        var ctype = blk.fl & 0x3F;
        var dec;
        if (ctype === 0) {
          if (blk.csz !== blk.usz) throw new Error("bundle: bad uncompressed block");
          dec = chunk;
        } else if (ctype === 2 || ctype === 3) {
          dec = lz4BlockDecompress(chunk, blk.usz);
        } else {
          throw new Error("bundle: unsupported block compression " + ctype);
        }
        covered.push(bi);
        stream.push(dec);
      }
      cov += blk.usz;
      pos += blk.csz;
      if (cov >= ggm.size) break;
    }
    if (cov < ggm.size) throw new Error("bundle: not enough blocks");
    if (pos > b.length) throw new Error("bundle: blocks out of range");

    // concat covered stream and search for the TimeManager pattern
    var streamLen = 0;
    for (var s1 = 0; s1 < stream.length; s1++) streamLen += stream[s1].length;
    var flat = new Uint8Array(streamLen);
    var fp = 0;
    for (var s2 = 0; s2 < stream.length; s2++) { flat.set(stream[s2], fp); fp += stream[s2].length; }

    var hits = [];
    var limit = Math.min(ggm.size, flat.length - TM_PATTERN.length + 1);
    for (var h = 0; h < limit; h++) {
      var ok = true;
      for (var pi = 0; pi < TM_PATTERN.length; pi++) {
        if (flat[h + pi] !== TM_PATTERN[pi]) { ok = false; break; }
      }
      if (ok) { hits.push(h); if (hits.length > 1) break; }
    }
    if (hits.length !== 1) {
      // 0 = already patched or unexpected build; >1 = ambiguous -> touch nothing
      return null;
    }
    var hit = hits[0];
    flat[hit + PATCH_OFFSET_IN_PATTERN] = PATCH_BYTE;

    // which covered block holds the patched byte?
    var rel = hit, patchBlockLocal = 0;
    var acc = 0;
    for (var cb = 0; cb < covered.length; cb++) {
      var cbl = covered[cb];
      if (rel < acc + blocks[cbl].usz) { patchBlockLocal = cbl; break; }
      acc += blocks[cbl].usz;
    }

    // rebuild blocksInfo: covered blocks become stored/uncompressed
    var newBlocksInfo = new Uint8Array(blocksInfo.length);
    newBlocksInfo.set(blocksInfo);
    var wp = 16 + 4;
    for (var wb = 0; wb < blocks.length; wb++) {
      if (covered.indexOf(wb) !== -1) {
        wrU32BE(newBlocksInfo, wp, blocks[wb].usz);          // usz
        wrU32BE(newBlocksInfo, wp + 4, blocks[wb].usz);      // csz = usz (stored)
        wrU16BE(newBlocksInfo, wp + 8, blocks[wb].fl & ~0x3F); // compression none
      }
      wp += 10;
    }

    // rebuild bundle file
    var total = headerLen + newBlocksInfo.length + (b.length - blobStart);
    // account for size delta of covered blocks (stored vs compressed)
    var delta = 0;
    for (var dc = 0; dc < covered.length; dc++) {
      delta += blocks[covered[dc]].usz - blocks[covered[dc]].csz;
    }
    total += delta;
    if (total > 4294967295 * 4294967295) throw new Error("bundle: too large");

    var out = new Uint8Array(total);
    out.set(b.subarray(0, headerLen), 0);           // header (patched below)
    out.set(newBlocksInfo, headerLen);              // uncompressed blocksInfo
    var op = headerLen + newBlocksInfo.length;
    // covered blocks: uncompressed data from flat stream
    var fs = 0;
    var acc2 = 0;
    for (var cb2 = 0; cb2 < covered.length; cb2++) {
      var idx = covered[cb2];
      var seg = flat.subarray(acc2, acc2 + blocks[idx].usz);
      out.set(seg, op);
      op += blocks[idx].usz;
      fs += blocks[idx].usz;
      acc2 += blocks[idx].usz;
    }
    // remaining blocks: verbatim from the original file, starting after the
    // last covered block's compressed data
    var lastCovered = covered[covered.length - 1];
    var restFileOff = blobStart;
    for (var ro = 0; ro <= lastCovered; ro++) restFileOff += blocks[ro].csz;
    out.set(b.subarray(restFileOff), op);

    // patch header fields: blocksInfo now uncompressed, new total size
    wrU32BE(out, headerLen - 12, newBlocksInfo.length); // cbis
    wrU32BE(out, headerLen - 8, ubis);                  // ubis (unchanged)
    wrU32BE(out, headerLen - 4, flags & ~0x3F);         // compression none
    wrU32BE(out, 0 + 0, rdU32BE(out, 0));               // (sig untouched)
    // int64 total size (BE, hi/lo)
    wrU32BE(out, headerLen - 20, Math.floor(total / 4294967296));
    wrU32BE(out, headerLen - 16, total % 4294967296);

    return out;
  }

  /* ------------------------------------------------------------------ */
  /* Main entry: patch the whole .data.unityweb if it is the GunSpin      */
  /* build; return new bytes or null to keep the original.                */
  /* ------------------------------------------------------------------ */
  function tryPatchDataFile(u8) {
    if (!(u8 instanceof Uint8Array) || u8.length < 64) return null;
    var c = parseContainer(u8);
    if (!c) return null; // not a UnityWebData container
    var i, entry = null;
    for (i = 0; i < c.entries.length; i++) {
      if (c.entries[i].name === "data.unity3d") { entry = c.entries[i]; break; }
    }
    if (!entry) return null;
    var patched = patchBundle(entry.data);
    if (!patched) return null;
    entry.size = patched.length;
    entry.data = patched;
    return rebuildContainer(c.entries, c.tableEnd);
  }

  /* ------------------------------------------------------------------ */
  /* Install the UnityLoader.Compression.decompress wrapper.             */
  /* ------------------------------------------------------------------ */
  function install(w) {
    var UL = w.UnityLoader;
    if (!UL || !UL.Compression || typeof UL.Compression.decompress !== "function") {
      if (w.console) w.console.warn("[GunSpin fix] UnityLoader not found — fix not installed");
      return false;
    }
    var orig = UL.Compression.decompress;
    if (UL.Compression.__gunSpinFixInstalled) return true;
    UL.Compression.decompress = function (data, cb) {
      var patched = null;
      try {
        patched = tryPatchDataFile(data);
      } catch (e) {
        if (w.console) w.console.warn("[GunSpin fix] patch error — serving original bytes", e);
      }
      if (patched) {
        if (w.console) w.console.log("[GunSpin fix] fixedDeltaTime 0.02 -> 0.005 applied (200 Hz physics, no more ground drop-out)");
        data = patched;
      }
      return orig.call(UL.Compression, data, cb);
    };
    UL.Compression.__gunSpinFixInstalled = true;
    if (w.console) w.console.log("[GunSpin fix] installed");
    return true;
  }

  var api = { tryPatchDataFile: tryPatchDataFile, install: install };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api; // Node (tests)
  }
  if (typeof window !== "undefined") {
    try { install(window); } catch (e) {
      if (window.console) window.console.warn("[GunSpin fix] install failed", e);
    }
  }
})();
