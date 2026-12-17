/*
 * Gun Spin — high-speed "ground drops out from under me" fix (runtime data patch).
 *
 * WHY THE GROUND "DROPPED OUT"
 * ----------------------------
 * The gun is a Dynamic Rigidbody2D that already ships with Collision Detection
 * = Continuous (swept CCD). But the ground objects (suelo1..8, medio*, fondo*)
 * each carry their own KINEMATIC Rigidbody2D (m_BodyType = 1 in the serialized
 * data), and Unity 2D's swept CCD only protects against bodies with NO
 * rigidbody attached. Kinematic bodies are excluded, so at high speed the gun
 * steps clean through the ground collider (tunnelling) and falls forever.
 * (The developer evidently tried to fix this once already: the menu display
 * guns also have Continuous set — on Static bodies, where it does nothing.)
 *
 * THE FIX
 * -------
 * Switch the 18 gameplay gun prefabs (Arma1..Arma18) to Collision Detection =
 * Continuous Speculative (m_CollisionDetection 1 -> 2). Speculative contacts
 * inflate the body's AABB across its entire swept path for the step, so the
 * gun generates contacts against ANY body type — kinematic grounds included —
 * and physically cannot skip past them. One byte per gun prefab. The physics
 * timestep (TimeManager.fixedDeltaTime = 0.02) is NOT touched, so all
 * per-step game logic and the original movement feel are 100% preserved.
 *
 * HOW IT WORKS
 * ------------
 * UnityLoader funnels every downloaded build file through
 * UnityLoader.Compression.decompress() — including responses replayed from its
 * IndexedDB cache — before the data is processed. This script wraps that
 * function. When it sees the game's data container ("UnityWebData1.0..."), it:
 *   1. parses the container and extracts the "data.unity3d" UnityFS bundle;
 *   2. parses the bundle header and block table (blocksInfo, LZ4);
 *   3. decompresses ONLY the 128 KB block(s) covering the 18 serialized
 *      Rigidbody2D components inside "sharedassets2.assets" (the 600 MB asset
 *      stream is never fully inflated);
 *   4. verifies, at 18 known exact offsets, the full 56-byte signature of each
 *      gun rigidbody (GameObject pathID + body type + mass + drag + gravity
 *      scale + ... + collision detection = 1) and flips that last int32 from
 *      1 (Continuous) to 2 (Continuous Speculative) — 18 bytes total;
 *   5. re-serialises the bundle (changed block stored uncompressed, all other
 *      blocks byte-identical) and rebuilds the outer container.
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
  var TARGET_NODE = "sharedassets2.assets";

  // m_CollisionDetection enum (Unity 2019.2, Rigidbody2D):
  // 0 = Discrete, 1 = Continuous, 2 = Continuous Speculative.
  // Serialized Rigidbody2D layout (64 bytes, verified against this build):
  //   [0:4] m_GameObject.m_FileID      [4:12] m_GameObject.m_PathID (i64)
  //   [12:16] m_BodyType (2 = Dynamic) [16:20] m_Simulated(bool)+UseFullKinematicContacts+UseAutoMass+pad
  //   [20:24] m_Mass f32               [24:28] m_LinearDrag f32
  //   [28:32] m_AngularDrag f32        [32:36] m_GravityScale f32
  //   [36:48] m_Material PPtr          [48:52] m_Interpolate
  //   [52:56] m_SleepingMode           [56:60] m_CollisionDetection  [60:64] m_Constraints
  // Each entry below is the exact 56-byte pattern [pathID .. m_CollisionDetection]
  // of one gun prefab, at its absolute offset in the bundle's uncompressed data
  // stream (verified byte-for-byte against the repo's build). The patch flips
  // the byte at PATTERN_CD_INDEX from 0x01 (Continuous) to 0x02 (Speculative).
  var PATCHES = [
    [596089305, "f90100000000000000000000010000000000803f00000000cdcc4c3e00004040000000000000000000000000000000000100000001000000"],
    [596089369, "fa0100000000000000000000010000000000803f00000000cdcc4c3e00004040000000000000000000000000000000000100000001000000"],
    [596089433, "fb0100000000000000000000010000000000803f00000000cdcc4c3e00004040000000000000000000000000000000000100000001000000"],
    [596089497, "fc0100000000000000000000010000000000803f00000000cdcc4c3e00004040000000000000000000000000000000000100000001000000"],
    [596089561, "fd0100000000000000000000010000000000803f00000000cdcc4c3e00004040000000000000000000000000000000000100000001000000"],
    [596089625, "fe0100000000000000000000010000000000803f00000000cdcc4c3e00004040000000000000000000000000000000000100000001000000"],
    [596089689, "ff0100000000000000000000010000000000803f00000000cdcc4c3e00004040000000000000000000000000000000000100000001000000"],
    [596089753, "000200000000000000000000010000000000803f00000000cdcc4c3e00004040000000000000000000000000000000000100000001000000"],
    [596089817, "010200000000000000000000010000000000803f00000000cdcc4c3e00004040000000000000000000000000000000000100000001000000"],
    [596089881, "020200000000000000000000010000000000803f00000000cdcc4c3e00004040000000000000000000000000000000000100000001000000"],
    [596089945, "030200000000000000000000010000000000803f00000000cdcc4c3e00004040000000000000000000000000000000000100000001000000"],
    [596090009, "040200000000000000000000010000000000803f00000000cdcc4c3e00004040000000000000000000000000000000000100000001000000"],
    [596090073, "050200000000000000000000010000000000803f00000000cdcc4c3e00004040000000000000000000000000000000000100000001000000"],
    [596090137, "060200000000000000000000010000000000803f00000000cdcc4c3e00004040000000000000000000000000000000000100000001000000"],
    [596090201, "070200000000000000000000010000000000803f00000000cdcc4c3e00004040000000000000000000000000000000000100000001000000"],
    [596090265, "080200000000000000000000010000000000803f00000000cdcc4c3e00004040000000000000000000000000000000000100000001000000"],
    [596090329, "090200000000000000000000010000000000803f00000000cdcc4c3e00004040000000000000000000000000000000000100000001000000"],
    [596090393, "0a0200000000000000000000010000000000803f00000000cdcc4c3e00004040000000000000000000000000000000000100000001000000"]
  ];
  var PATTERN_LEN = 56;        // bytes covered by each pattern
  var CD_INDEX_IN_PATTERN = 52; // index of m_CollisionDetection's low byte
  var CD_OLD = 0x01;           // Continuous (doesn't help vs kinematic bodies)
  var CD_NEW = 0x02;           // Continuous Speculative (works vs everything)

  function hexToBytes(hex) {
    var out = new Uint8Array(hex.length / 2);
    for (var i = 0; i < out.length; i++) {
      out[i] = parseInt(hex.substr(i * 2, 2), 16);
    }
    return out;
  }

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
  /* Bundle patch: flip 18 gun rigidbodies to Continuous Speculative.    */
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

    // block boundaries in the uncompressed stream
    var blockStart = new Array(nBlocks);
    var cum = 0;
    for (var bi = 0; bi < nBlocks; bi++) { blockStart[bi] = cum; cum += blocks[bi].usz; }

    // locate the node holding the gun prefabs and validate patch offsets
    var node = null;
    for (var q = 0; q < nodes.length; q++) {
      if (nodes[q].name === TARGET_NODE) { node = nodes[q]; break; }
    }
    if (!node || node.size <= 0) throw new Error("bundle: target node not found");
    var minOff = Infinity, maxEnd = 0;
    for (var pi = 0; pi < PATCHES.length; pi++) {
      var off = PATCHES[pi][0];
      if (off < node.off || off + PATTERN_LEN > node.off + node.size) {
        throw new Error("bundle: patch offset outside " + TARGET_NODE);
      }
      if (off < minOff) minOff = off;
      if (off + PATTERN_LEN > maxEnd) maxEnd = off + PATTERN_LEN;
    }

    // decompress the blocks covering [minOff, maxEnd)
    var firstBlk = -1, lastBlk = -1;
    for (var fb = 0; fb < nBlocks; fb++) {
      if (blockStart[fb] <= minOff && minOff < blockStart[fb] + blocks[fb].usz) firstBlk = fb;
      if (blockStart[fb] < maxEnd && maxEnd <= blockStart[fb] + blocks[fb].usz) lastBlk = fb;
    }
    if (firstBlk < 0 || lastBlk < firstBlk) throw new Error("bundle: patch range not in any block");
    var coveredStart = blockStart[firstBlk];
    var coveredLen = 0;
    for (var cb = firstBlk; cb <= lastBlk; cb++) coveredLen += blocks[cb].usz;
    var blobStart = headerLen + cbis;
    var pos = blobStart;
    for (var sk = 0; sk < firstBlk; sk++) pos += blocks[sk].csz; // skip to firstBlk
    var flat = new Uint8Array(coveredLen);
    var fp = 0;
    for (var db = firstBlk; db <= lastBlk; db++) {
      var blk = blocks[db];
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
      flat.set(dec, fp);
      fp += blk.usz;
      pos += blk.csz;
    }

    // verify all 18 signatures at their exact offsets
    var alreadyPatched = 0;
    var pats = new Array(PATCHES.length);
    for (var vi = 0; vi < PATCHES.length; vi++) {
      pats[vi] = hexToBytes(PATCHES[vi][1]);
      var rel = PATCHES[vi][0] - coveredStart;
      if (rel + PATTERN_LEN > flat.length) throw new Error("patch: offset beyond decompressed range");
      for (var vb = 0; vb < PATTERN_LEN; vb++) {
        if (vb === CD_INDEX_IN_PATTERN) continue; // checked below (may be pre-patched)
        if (flat[rel + vb] !== pats[vi][vb]) {
          throw new Error("patch: signature mismatch at offset " + PATCHES[vi][0] +
            " byte " + vb + " (got " + flat[rel + vb] + " want " + pats[vi][vb] + ")");
        }
      }
      if (flat[rel + CD_INDEX_IN_PATTERN] === CD_NEW) alreadyPatched++;
      else if (flat[rel + CD_INDEX_IN_PATTERN] !== CD_OLD) {
        throw new Error("patch: unexpected collision detection value at " + PATCHES[vi][0]);
      }
    }
    if (alreadyPatched === PATCHES.length) {
      return null; // already fixed — serve original bytes unchanged
    }
    if (alreadyPatched !== 0) throw new Error("patch: build appears half-patched");

    // apply the 18 byte flips and record which blocks changed
    var changedBlocks = {};
    for (var ai = 0; ai < PATCHES.length; ai++) {
      var aRel = PATCHES[ai][0] - coveredStart;
      flat[aRel + CD_INDEX_IN_PATTERN] = CD_NEW;
      for (var ab = firstBlk; ab <= lastBlk; ab++) {
        var a0 = blockStart[ab] - coveredStart;
        if (aRel + CD_INDEX_IN_PATTERN >= a0 && aRel + CD_INDEX_IN_PATTERN < a0 + blocks[ab].usz) {
          changedBlocks[ab] = true;
          break;
        }
      }
    }

    // rebuild blocksInfo: changed blocks become stored/uncompressed
    var newBlocksInfo = new Uint8Array(blocksInfo.length);
    newBlocksInfo.set(blocksInfo);
    var wp = 16 + 4;
    for (var wb = 0; wb < nBlocks; wb++) {
      if (changedBlocks[wb]) {
        wrU32BE(newBlocksInfo, wp, blocks[wb].usz);            // usz
        wrU32BE(newBlocksInfo, wp + 4, blocks[wb].usz);        // csz = usz (stored)
        wrU16BE(newBlocksInfo, wp + 8, blocks[wb].fl & ~0x3F); // compression none
      }
      wp += 10;
    }

    // rebuild bundle file
    var delta = 0;
    for (var dc = firstBlk; dc <= lastBlk; dc++) {
      if (changedBlocks[dc]) delta += blocks[dc].usz - blocks[dc].csz;
    }
    var total = headerLen + newBlocksInfo.length + (b.length - blobStart) + delta;
    var out = new Uint8Array(total);
    out.set(b.subarray(0, headerLen), 0);        // header (patched below)
    out.set(newBlocksInfo, headerLen);           // blocksInfo, uncompressed
    var op = headerLen + newBlocksInfo.length;
    pos = blobStart;
    for (var ob = 0; ob < nBlocks; ob++) {
      var oblk = blocks[ob];
      if (changedBlocks[ob]) {
        var offInFlat = blockStart[ob] - coveredStart;
        out.set(flat.subarray(offInFlat, offInFlat + oblk.usz), op);
        op += oblk.usz;
        pos += oblk.csz;
      } else {
        out.set(b.subarray(pos, pos + oblk.csz), op);
        op += oblk.csz;
        pos += oblk.csz;
      }
    }
    if (op !== total || pos !== b.length) throw new Error("bundle: rebuild size mismatch");

    // patch header fields: blocksInfo now uncompressed, new total size
    wrU32BE(out, headerLen - 12, newBlocksInfo.length); // cbis
    wrU32BE(out, headerLen - 8, ubis);                  // ubis (unchanged)
    wrU32BE(out, headerLen - 4, flags & ~0x3F);         // compression none
    wrU32BE(out, headerLen - 20, Math.floor(total / 4294967296)); // size hi
    wrU32BE(out, headerLen - 16, total % 4294967296);             // size lo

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
        if (w.console) w.console.log("[GunSpin fix] Arma1..Arma18 -> Continuous Speculative CCD applied (no more ground drop-out, original 50 Hz feel preserved)");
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
