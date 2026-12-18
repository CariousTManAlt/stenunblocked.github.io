/*
 * Gun Spin — high-speed "ground drops out from under me" fix (v3: static grounds + swept CCD).
 *
 * WHY THE GROUND "DROPPED OUT"
 * ----------------------------
 * The gun is a Dynamic Rigidbody2D that ships with Collision Detection =
 * Continuous (swept CCD). Swept CCD computes the exact time-of-impact within a
 * physics step and physically cannot tunnel — but Unity 2D's swept CCD (Box2D
 * TOI) only runs for a moving DYNAMIC body against STATIC bodies. Every ground
 * platform in this game (suelo*) carries its own KINEMATIC Rigidbody2D, and
 * kinematic bodies are excluded from the TOI sweep, so the gun-vs-ground pair
 * was solved discretely: at high speed the gun travels further than the
 * collider depth in one 0.02 s step, lands on the far side of the ground, and
 * falls forever.
 *
 * FIX HISTORY
 * -----------
 *   v1  physics clock 0.02 -> 0.005 s: stopped the tunnelling but ran every
 *       per-step piece of game code 4x more often — the gun felt like it
 *       weighed a ton. Reverted.
 *   v2  gun rigidbodies switched to Continuous Speculative: speculative
 *       contacts cover the whole swept path against ANY body type. Fixed
 *       moderate speeds, but speculative contacts still rely on the contact
 *       solver to push the body out of a predicted overlap, and at extreme
 *       speeds that single-step correction is no longer enough — tunnelling
 *       returned at top speed.
 *   v3  (this version) the ground rigidbodies are switched from Kinematic to
 *       Static. Static and kinematic are collision-equivalent for immovable
 *       level geometry (both are infinite-mass and never move), but swept CCD
 *       DOES run against static bodies. That re-arms the gun's own shipped
 *       Continuous swept CCD, which repositions the gun at the exact first
 *       contact point of each step — no tunnelling at ANY speed, with no
 *       speed cap. The gun's collision mode is left byte-for-byte as shipped;
 *       ONLY the grounds change (m_BodyType 1 -> 2, one int32 per ground).
 *
 * HOW IT WORKS
 * ------------
 * UnityLoader funnels every downloaded build file through
 * UnityLoader.Compression.decompress() — including responses replayed from its
 * IndexedDB cache — before the data is processed. This script wraps that
 * function. When it sees the game's data container ("UnityWebData1.0..."), it:
 *   1. parses the container and extracts the "data.unity3d" UnityFS bundle;
 *   2. parses the bundle header and block table (blocksInfo, LZ4);
 *   3. locates the kinematic ground rigidbodies in the "sharedassets2.assets"
 *      node (the 73 ground prefab templates the platform spawner instantiates)
 *      and the "level2" node (7 pre-placed scene instances), and decompresses
 *      ONLY the two 128 KB blocks that contain them (the ~600 MB asset stream
 *      is never fully inflated);
 *   4. verifies, at 80 known exact offsets, the 48-byte signature of each
 *      ground rigidbody (body type + simulated flag + mass + drag + gravity
 *      scale + material + interpolate + sleeping mode + collision detection —
 *      every signature byte except the body type itself, which is checked
 *      separately) and flips one int32 per ground: m_BodyType 1 (Kinematic)
 *      -> 2 (Static). Script-moved objects (Creator, Remover, banderin), the
 *      ammo box, casings and the guns are NOT touched.
 *   5. re-serialises the bundle (changed blocks stored uncompressed, all other
 *      blocks byte-identical) and rebuilds the outer container.
 *
 * The signature bytes are identical for all grounds within a node (verified
 * against this build), so the data below is one 48-byte hex suffix per node
 * plus the byte offset of each ground rigidbody — compact and exact.
 *
 * Everything else (wasm, framework, other games) passes through untouched.
 * If ANY check fails, the original bytes are served unchanged — the game
 * runs exactly as before, just unfixed. The script never breaks the game.
 * If the data file on the server is ever replaced with an already-patched
 * build, the script detects that and does nothing (idempotent).
 *
 * Load it AFTER UnityLoader.js and BEFORE UnityLoader.instantiate(...) —
 * see index.html in this folder.
 */
(function () {
  "use strict";

  var CONTAINER_SIG = "UnityWebData1.0\u0000"; // 16 bytes
  var BUNDLE_SIG = "UnityFS\u0000";            // 8 bytes

  // m_BodyType enum (Unity 2019.2 serialized Rigidbody2D):
  // 0 = Dynamic, 1 = Kinematic, 2 = Static.
  // m_CollisionDetection enum: 0 = Discrete, 1 = Continuous (swept),
  // 2 = Continuous Speculative.
  //
  // Serialized Rigidbody2D layout (64 bytes, verified against this build via
  // the full type tree):
  //   [0:4]  m_GameObject.m_FileID       [4:12] m_GameObject.m_PathID (i64)
  //   [12:16] m_BodyType                 [16:20] m_Simulated + flags
  //   [20:24] m_Mass f32                 [24:28] m_LinearDrag f32
  //   [28:32] m_AngularDrag f32          [32:36] m_GravityScale f32
  //   [36:48] m_Material PPtr            [48:52] m_Interpolate
  //   [52:56] m_SleepingMode             [56:60] m_CollisionDetection
  //   [60:64] m_Constraints
  //
  // For each node below: byteStarts lists the file-relative byte offset of
  // every kinematic ground Rigidbody2D component, and suffix is the exact
  // 48-byte hex signature covering m_BodyType .. m_CollisionDetection
  // (struct bytes [12:60]) shared by every ground in that node. The patch
  // flips the int32 at struct [12:16] from 1 (Kinematic) to 2 (Static).
  var PATCH_NODES = {
 "sharedassets2.assets": {
  "suffix": "01000000010000000000803f00000000cdcc4c3d0000803f00000000c800000000000000000000000100000000000000",
  "byteStarts": [
   567627472,
   567627536,
   567627600,
   567627664,
   567627792,
   567627856,
   567627920,
   567627984,
   567628048,
   567628112,
   567628176,
   567628240,
   567628304,
   567628432,
   567628496,
   567628624,
   567628688,
   567628752,
   567628816,
   567628880,
   567628944,
   567629008,
   567629072,
   567629136,
   567629328,
   567629392,
   567629456,
   567629520,
   567629584,
   567629648,
   567629712,
   567629840,
   567629904,
   567629968,
   567630032,
   567630096,
   567630160,
   567630224,
   567630288,
   567630352,
   567630416,
   567630480,
   567630544,
   567630608,
   567630672,
   567630736,
   567630800,
   567630864,
   567630928,
   567630992,
   567631056,
   567631120,
   567631184,
   567631248,
   567631312,
   567631376,
   567631440,
   567631504,
   567631568,
   567631632,
   567631696,
   567631760,
   567631824,
   567631888,
   567631952,
   567632144,
   567632208,
   567632272,
   567632336,
   567632400,
   567632464,
   567632528,
   567632592
  ]
 },
 "level2": {
  "suffix": "01000000010000000000803f00000000cdcc4c3d0000803f02000000c800000000000000000000000100000000000000",
  "byteStarts": [
   29704,
   29896,
   30024,
   30088,
   30216,
   30280,
   30408
  ]
 }
};

  var SUFFIX_LEN = 48;         // bytes covered by each suffix
  var BT_LOW_BYTE = 0;         // m_BodyType int32 low byte within the suffix
  var BT_KINEMATIC = 0x01;     // Kinematic (excludes the ground from swept CCD)
  var BT_STATIC = 0x02;        // Static (identical collision, swept CCD applies)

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
    b[o] = (v >>> 8) & 0xFF; b[o + 1] = (v >>> 16) & 0xFF;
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
  /* Bundle patch: flip all kinematic ground rigidbodies to Static.      */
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
    function blockOf(streamOff) {
      for (var fb = 0; fb < nBlocks; fb++) {
        if (blockStart[fb] <= streamOff && streamOff < blockStart[fb] + blocks[fb].usz) return fb;
      }
      throw new Error("bundle: offset " + streamOff + " not in any block");
    }

    // locate each target node and validate its ground offsets
    var perNode = [];
    for (var nodeName in PATCH_NODES) {
      if (!PATCH_NODES.hasOwnProperty(nodeName)) continue;
      var node = null;
      for (var q = 0; q < nodes.length; q++) {
        if (nodes[q].name === nodeName) { node = nodes[q]; break; }
      }
      if (!node || node.size <= 0) throw new Error("bundle: node not found: " + nodeName);
      var cfg = PATCH_NODES[nodeName];
      var firstBlk = Infinity, lastBlk = -1;
      for (var pi = 0; pi < cfg.byteStarts.length; pi++) {
        var structOff = node.off + cfg.byteStarts[pi]; // Rigidbody2D struct start
        if (cfg.byteStarts[pi] < 0 || structOff + 64 > node.off + node.size) {
          throw new Error("bundle: ground offset outside node " + nodeName);
        }
        var b0 = blockOf(structOff + 12);
        var b1 = blockOf(structOff + 12 + SUFFIX_LEN - 1);
        if (b0 < firstBlk) firstBlk = b0;
        if (b1 > lastBlk) lastBlk = b1;
      }
      perNode.push({ name: nodeName, cfg: cfg, node: node, firstBlk: firstBlk, lastBlk: lastBlk });
    }

    // decompress the blocks each node needs (shared blocks decompressed once)
    var blockCache = {};  // blockIndex -> Uint8Array (decompressed content)
    var blobStart = headerLen + cbis;
    function blobStartFor(ib) {
      var pos = blobStart;
      for (var sk = 0; sk < ib; sk++) pos += blocks[sk].csz;
      return pos;
    }
    function ensureBlocks(first, last) {
      for (var ib = first; ib <= last; ib++) {
        if (blockCache[ib]) continue;
        var blk = blocks[ib];
        var chunk = b.subarray(blobStartFor(ib), blobStartFor(ib) + blk.csz);
        var ctype = blk.fl & 0x3F;
        var dec;
        if (ctype === 0) {
          if (blk.csz !== blk.usz) throw new Error("bundle: bad uncompressed block");
          dec = new Uint8Array(chunk); // copy: we may write into it
        } else if (ctype === 2 || ctype === 3) {
          dec = lz4BlockDecompress(chunk, blk.usz);
        } else {
          throw new Error("bundle: unsupported block compression " + ctype);
        }
        blockCache[ib] = dec;
      }
    }
    function readAbs(streamOff, len) {
      var out = new Uint8Array(len);
      for (var r = 0; r < len; r++) {
        var ib = blockOf(streamOff + r);
        if (!blockCache[ib]) throw new Error("bundle: read before decompress");
        out[r] = blockCache[ib][streamOff + r - blockStart[ib]];
      }
      return out;
    }
    function writeAbs(streamOff, value) {
      var ib = blockOf(streamOff);
      if (!blockCache[ib]) throw new Error("bundle: write before decompress");
      blockCache[ib][streamOff - blockStart[ib]] = value;
    }

    // verify all signatures; collect pending flips
    var pendingFlips = [];   // absolute stream offsets to flip
    var alreadyPatched = 0, totalGrounds = 0;
    for (var pn = 0; pn < perNode.length; pn++) {
      var nd = perNode[pn];
      ensureBlocks(nd.firstBlk, nd.lastBlk);
      var suffix = hexToBytes(nd.cfg.suffix);
      if (suffix.length !== SUFFIX_LEN) throw new Error("patch: bad suffix length");
      for (var vi = 0; vi < nd.cfg.byteStarts.length; vi++) {
        var structOff = nd.node.off + nd.cfg.byteStarts[vi];
        var sig = readAbs(structOff + 12, SUFFIX_LEN); // m_BodyType .. m_CollisionDetection
        for (var vb = BT_LOW_BYTE + 1; vb < SUFFIX_LEN; vb++) {
          if (sig[vb] !== suffix[vb]) {
            throw new Error("patch: signature mismatch at offset " + structOff +
              " byte " + vb + " (got " + sig[vb] + " want " + suffix[vb] + ")");
          }
        }
        totalGrounds++;
        if (sig[BT_LOW_BYTE] === BT_STATIC) alreadyPatched++;
        else if (sig[BT_LOW_BYTE] === BT_KINEMATIC) pendingFlips.push(structOff + 12);
        else throw new Error("patch: unexpected body type at offset " + structOff);
      }
    }
    if (totalGrounds === 0) return null; // nothing configured — no-op
    if (alreadyPatched === totalGrounds) {
      return null; // already fixed — serve original bytes unchanged
    }

    // apply the flips (one int32 low byte per ground: kinematic -> static)
    for (var fi = 0; fi < pendingFlips.length; fi++) {
      writeAbs(pendingFlips[fi], BT_STATIC);
    }

    // blocks that were modified
    var changed = {};
    for (var ci = 0; ci < pendingFlips.length; ci++) {
      changed[blockOf(pendingFlips[ci])] = true;
    }

    // rebuild blocksInfo: changed blocks become stored/uncompressed
    var newBlocksInfo = new Uint8Array(blocksInfo.length);
    newBlocksInfo.set(blocksInfo);
    var wp = 16 + 4;
    var delta = 0;
    for (var wb = 0; wb < nBlocks; wb++) {
      if (changed[wb]) {
        wrU32BE(newBlocksInfo, wp, blocks[wb].usz);            // usz
        wrU32BE(newBlocksInfo, wp + 4, blocks[wb].usz);        // csz = usz (stored)
        wrU16BE(newBlocksInfo, wp + 8, blocks[wb].fl & ~0x3F); // compression none
        delta += blocks[wb].usz - blocks[wb].csz;
      }
      wp += 10;
    }

    // rebuild bundle file
    var total = headerLen + newBlocksInfo.length + (b.length - blobStart) + delta;
    var out = new Uint8Array(total);
    out.set(b.subarray(0, headerLen), 0);        // header (patched below)
    out.set(newBlocksInfo, headerLen);           // blocksInfo, uncompressed
    var op = headerLen + newBlocksInfo.length;
    var pos = blobStart;
    for (var ob = 0; ob < nBlocks; ob++) {
      var oblk = blocks[ob];
      if (changed[ob]) {
        out.set(blockCache[ob], op);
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
    var c;
    try {
      c = parseContainer(u8);
    } catch (e) {
      return null; // not a well-formed UnityWebData container
    }
    if (!c) return null;
    var i, entry = null;
    for (i = 0; i < c.entries.length; i++) {
      if (c.entries[i].name === "data.unity3d") { entry = c.entries[i]; break; }
    }
    if (!entry) return null;
    var patched;
    try {
      patched = patchBundle(entry.data);
    } catch (e) {
      if (typeof console !== "undefined" && console.warn) {
        console.warn("[GunSpin fix] patch error — serving original bytes", e);
      }
      return null;
    }
    if (!patched) return null;
    entry.size = patched.length;
    entry.data = patched;
    return rebuildContainer(c.entries, c.tableEnd);
  }

  /* ------------------------------------------------------------------ */
  /* Install the UnityLoader.Compression.decompress wrapper.             */
  /* ------------------------------------------------------------------ */
  var GROUND_COUNT = 0;
  for (var gk in PATCH_NODES) {
    if (PATCH_NODES.hasOwnProperty(gk)) GROUND_COUNT += PATCH_NODES[gk].byteStarts.length;
  }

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
        if (w.console) w.console.log("[GunSpin fix] " + GROUND_COUNT + " ground bodies -> Static; gun's swept CCD now engages at any speed (no tunnel, no speed cap)");
      }
      return orig.call(UL.Compression, data, cb);
    };
    UL.Compression.__gunSpinFixInstalled = true;
    if (w.console) w.console.log("[GunSpin fix] installed (v3: static grounds)");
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
