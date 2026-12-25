/**
 * 模块职责：在 Creator 生成之后、Gradle 打包之前压缩发布副本。
 * 关键约束：不改源图、图集尺寸、UUID 或背景音乐；不对同一产物重复量化。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const sharp = require('sharp');
const root = path.resolve(__dirname, '..');
const build = path.join(root, 'build');
const cache = path.join(build, 'release-media-cache', 'v2');
const out = path.join(build, 'jsb-link', 'assets');

sharp.cache(false);
sharp.concurrency(2);

async function pixels(bytes) {
    return sharp(bytes).toColourspace('srgb').ensureAlpha().raw().toBuffer({resolveWithObject: true});
}

// 在预乘空间比较颜色，透明区域中的隐藏 RGB 不应导致错误拒绝。
async function acceptable(source, encoded) {
    const a = await pixels(source);
    const b = await pixels(encoded);
    if (a.info.width !== b.info.width || a.info.height !== b.info.height || a.data.length !== b.data.length) return false;
    let alpha = 0, rgb = 0;
    for (let i = 0; i < a.data.length; i += 4) {
        const x = a.data[i + 3], y = b.data[i + 3];
        if ((!x && y) || (x === 255 && y < 250)) return false;
        alpha += Math.abs(x - y);
        for (let k = i; k < i + 3; ++k) rgb += Math.abs(a.data[k] * x - b.data[k] * y);
    }
    const n = a.info.width * a.info.height;
    return alpha <= 1.8 * n && rgb <= 4 * 3 * 255 * n;
}

// 量化后的图集需要还原原始 alpha，否则骨骼动画四边形会带出灰边。
async function encode(input) {
    let bytes = await sharp(input).png({quality: 88, palette: true, effort: 3, dither: 0.6, compressionLevel: 9}).toBuffer();
    if (bytes.length >= input.length * 0.95) return Buffer.alloc(0);
    if ((await sharp(input).metadata()).hasAlpha) {
        const a = await pixels(input), b = await pixels(bytes);
        for (let i = 3; i < b.data.length; i += 4) {
            b.data[i] = a.data[i];
            if (!a.data[i]) b.data[i - 1] = b.data[i - 2] = b.data[i - 3] = 0;
        }
        bytes = await sharp(b.data, {raw: a.info}).png({compressionLevel: 9}).toBuffer();
    }
    if (bytes.length < input.length * 0.95 && await acceptable(input, bytes)) return bytes;
    return Buffer.alloc(0);
}

async function main() {
    const apply = process.argv[2] === '--apply';
    if (!apply && process.argv[2] !== '--prepare') throw Error('Specify --prepare or --apply');
    fs.mkdirSync(cache, {recursive: true});
    let total = 0, saved = 0, images = 0;
    for (const bundle of ['chapter-1', 'chapter-2', 'chapter-3', 'resources']) {
        const dir = path.join(out, bundle, 'native');
        for (const name of fs.readdirSync(dir, {recursive: true})) {
            if (!name.endsWith('.png')) continue;
            const file = path.join(dir, name);
            if (fs.statSync(file).size < 49152) continue;
            const input = fs.readFileSync(file);
            const key = crypto.createHash('sha256').update(input).digest('hex');
            const target = path.join(cache, key + path.extname(name));
            if (!fs.existsSync(target)) {
                const encoded = await encode(input);
                fs.writeFileSync(target + '.part', encoded);
                fs.renameSync(target + '.part', target);
            }
            const length = fs.statSync(target).size;
            ++total;
            if (!length || length >= input.length) continue;
            if (apply) fs.copyFileSync(target, file);
            saved += input.length - length;
            ++images;
        }
        console.log(bundle, {apply, total, images, saved});
    }
}
main().catch(err => { console.error(err); process.exitCode = 1; });
