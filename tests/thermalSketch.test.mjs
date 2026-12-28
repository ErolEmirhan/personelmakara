import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createThermalSketch, fitThermalDimensions, unpackThermalSketch, THERMAL_WIDTH, THERMAL_MAX_HEIGHT } from '../src/utils/thermalSketch.js';
import { buildCategoryImageAction } from '../src/utils/categoryImage.js';

test('fit preserves aspect ratio and bounds thermal roll dimensions', () => {
  assert.deepEqual(fitThermalDimensions(4000, 3000), { width: 384, height: 288 });
  assert.deepEqual(fitThermalDimensions(1000, 5000), { width: 230, height: 1152 });
  assert.throws(() => fitThermalDimensions(0, 1), /boyutu/);
});
test('transparent and white pixels leave paper blank; black outlines survive pencil filter', () => {
  const w = 64, h = 48, rgba = new Uint8ClampedArray(w * h * 4).fill(255);
  for (let y = 8; y < 40; y++) {
    for (let x = 15; x < 18; x++) {
      const off = (y*w+x)*4; rgba[off]=rgba[off+1]=rgba[off+2]=0;
    }
  }
  rgba.set([0,0,0,0], 0);
  const bits = createThermalSketch(rgba,w,h);
  const pixels = unpackThermalSketch(bits,w,h);
  assert.equal(pixels[0],255);
  assert.equal(pixels[(24*w+16)*4],0);
  assert.equal(bits.length,w*h/8);
  for(let i=0;i<pixels.length;i+=4) {
    assert.ok(pixels[i]===0 || pixels[i]===255);
    assert.equal(pixels[i],pixels[i+1]); assert.equal(pixels[i],pixels[i+2]);
    assert.equal(pixels[i+3],255);
  }
});
test('full-width max-height bitmap is compact and payload excludes original image', () => {
  const width = THERMAL_WIDTH, height = THERMAL_MAX_HEIGHT;
  const bits = Buffer.alloc(Math.ceil(width/8)*height, 0xaa).toString('base64');
  const action = buildCategoryImageAction({id: 42,is_manager:true},'bosna',9,{width,height,bits,preview:'photo'});
  assert.equal(action.raster.bits,bits); assert.equal(action.categoryId,'9');
  assert.equal(action.type,'print_category_image');
  assert.ok(JSON.stringify(action).length < 75000);
  assert.equal(action.raster.preview,undefined);
  assert.equal(action.items,undefined);
  assert.throws(()=>buildCategoryImageAction({id:42,is_chef:true},'bosna',9,{width,height,bits}),/yetki/);
  assert.throws(()=>buildCategoryImageAction({id:42,is_manager:true},'makara',9,{width,height,bits}),/yetki/);
  assert.throws(()=>buildCategoryImageAction({id:42,is_manager:true},'bosna',9,{width,height,bits:'x'}),/hazır/);
});
