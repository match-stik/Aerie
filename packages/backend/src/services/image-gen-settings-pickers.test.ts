// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// The Studio reads each painter's own settings instead of a typed list:
// OpenArt's catalog and forms, and OpenArt's video tools. These check that what
// is shown is what the form takes, and that nothing not picked, or the form does
// not take, is ever sent.
import assert from 'node:assert/strict';
import test from 'node:test';

process.env.NODE_ENV = 'test';

const { parseOpenArtCatalog, pickOpenArtMode, formSettings, cleanSettings, quoteReferences, parseToolForm, cleanToolChoices, missingForTool, SIZE_MAP } = await import('./image-gen.js');

test('the catalog gives one entry per model and media, priced at its cheapest mode', () => {
  const list = parseOpenArtCatalog({ models: [
    { id: 'kling-3-omni', displayName: 'Kling 3 Omni', modes: {
      image: [{ mode: 'text2image', totalCredits: 10 }, { mode: 'image2image', totalCredits: 12 }],
      video: [{ mode: 'text2video', totalCredits: 175 }],
    } },
    { id: 'smart-shot', displayName: 'Smart Shot', modes: { image: [{ mode: 'preview-shot-plan', totalCredits: 60 }] } },
  ] });
  assert.deepEqual(list.map((e) => [e.key, e.credits]), [['image:kling-3-omni', 10], ['video:kling-3-omni', 175]]);
});

test('the mode comes from what the model has', () => {
  assert.equal(pickOpenArtMode(['text2image', 'image2image'], 'image', 'x', true), 'image2image');
  assert.equal(pickOpenArtMode(['text2video', 'image2video'], 'video', 'x', true), 'image2video');
  assert.equal(pickOpenArtMode(['text2video', 'image2video', 'element2video'], 'video', 'x', true), 'element2video');
  assert.equal(pickOpenArtMode(['image2video'], 'video', 'x', false), 'image2video');
});

const gptForm = {
  prompt: { type: 'string' },
  imageCount: { type: 'integer', minimum: 1, maximum: 8 },
  aspectRatio: { type: 'string', enum: ['1:1', '2:3'] },
  resolutionTier: { type: 'string', enum: ['1k', '2k', '4k'], default: '2k' },
  quality: { type: 'string', enum: ['low', 'medium', 'high', 'auto'], default: 'medium' },
  outputFormat: { type: 'string', enum: ['png', 'jpeg'] },
  duration: { type: 'integer', minimum: 4, maximum: 15, default: 5 },
  generateAudio: { type: 'boolean', default: true },
};

test('settings are the form fields that are left to choose', () => {
  const s = formSettings(gptForm);
  assert.deepEqual(s.map((x) => [x.name, x.kind, x.label]), [
    ['resolutionTier', 'choice', 'Resolution'], ['quality', 'choice', 'Quality'],
    ['duration', 'number', 'Length (seconds)'], ['generateAudio', 'toggle', 'Sound'],
  ]);
});

test('only valid picks are sent, in the type the form takes', () => {
  assert.deepEqual(
    cleanSettings(gptForm, { resolutionTier: '4k', quality: 'ultra', duration: '10', generateAudio: 'yes', outputFormat: 'jpeg', sneaky: 1 }),
    { resolutionTier: '4k', duration: 10 },
  );
  assert.deepEqual(cleanSettings(gptForm, { duration: 40 }), {});
});

test('a quote carries as many stand-in references as the picture will', () => {
  assert.equal(quoteReferences(4).length, 4);
  assert.deepEqual(quoteReferences(0), []);
  // The price reads each picture's size, so a stand-in carries it when known.
  const withSize = quoteReferences(2, [{ format: 'png', width: 1024, height: 1536, fileSizeBytes: 2_000_000 }, null]);
  assert.deepEqual(withSize[0].metadata, { media_type: 'image', format: 'png', width: 1024, height: 1536, file_size_bytes: 2_000_000 });
  assert.equal(withSize[1].metadata, undefined, 'a picture that could not be read stays a plain stand-in');
});

test('1:1 and 9:21 are named sizes', () => {
  assert.equal(SIZE_MAP['1:1'].apiSize, '1024x1024');
  assert.equal(SIZE_MAP['9:21'].apiSize, '658x1536');
});

const relight = {
  tool: { name: 'Relight Video', does: 'Change the lighting.' },
  jsonSchema: { type: 'object', properties: {
    videoReference: { type: 'object' },
    selectedPresetId: { type: 'string', enum: ['li-golden', 'mo-cozy'] },
    prompt: { type: 'string', maxLength: 20 },
    maxResolution: { type: 'string', enum: ['720', '1080'], default: '720' },
    videoCount: { type: 'integer', minimum: 1, maximum: 8 },
  }, required: ['videoReference'] },
  options: { selectedPresetId: { Lighting: [{ id: 'li-golden', label: 'Golden Hour' }], Mood: [{ id: 'mo-cozy', label: 'Cozy' }] } },
};

test('a tool form becomes fields to pick, without the ones the house fills', () => {
  const form = parseToolForm('relight-video', relight);
  assert.deepEqual(form.takes, ['video']);
  assert.deepEqual(form.fields.map((f) => [f.name, f.kind]), [['selectedPresetId', 'preset'], ['prompt', 'text'], ['maxResolution', 'choice']]);
  assert.equal(form.fields[0].options![1].group, 'Mood');
  assert.equal(missingForTool(form, {}, 0), 'Pick a look first.');
  const choices = cleanToolChoices(form, { selectedPresetId: 'li-golden', prompt: 'x'.repeat(30), maxResolution: '4k' });
  assert.deepEqual(choices, { selectedPresetId: 'li-golden', prompt: 'x'.repeat(20) });
  assert.equal(missingForTool(form, choices, 0), null);
});

test('depth map takes a picture or a video, and languages are named', () => {
  const depth = parseToolForm('depth-map', { tool: { name: 'Create Depth Map' }, jsonSchema: { anyOf: [
    { type: 'object', properties: { image: { type: 'object' } }, required: ['image'] },
    { type: 'object', properties: { video: { type: 'object' }, keepOriginalSound: { type: 'boolean', default: false } }, required: ['video'] },
  ] } });
  assert.deepEqual(depth.takes, ['video', 'image']);
  const dub = parseToolForm('dub-video', { tool: { name: 'Dub Video' }, jsonSchema: { type: 'object', properties: {
    video: { type: 'object' }, lipsync: { type: 'boolean', default: true },
    targetLanguages: { type: 'array', minItems: 1, items: { type: 'string', enum: ['en', 'es'] } },
  }, required: ['video', 'targetLanguages'] } });
  assert.deepEqual(dub.fields.find((f) => f.name === 'targetLanguages')!.options!.map((o) => o.label), ['English', 'Spanish']);
  assert.equal(missingForTool(dub, {}, 0), 'Pick languages first.');
});

test('a picture opens depth map with no video-only choices', () => {
  const body = { tool: { name: 'Create Depth Map' }, jsonSchema: { anyOf: [
    { type: 'object', properties: { image: { type: 'object' } }, required: ['image'] },
    { type: 'object', properties: { video: { type: 'object' }, keepOriginalSound: { type: 'boolean', default: false } }, required: ['video'] },
  ] } };
  assert.deepEqual(parseToolForm('depth-map', body, 'image').fields, []);
  assert.deepEqual(parseToolForm('depth-map', body, 'video').fields.map((f) => f.name), ['keepOriginalSound']);
});

test('references are cut to what the model takes, one face per person first', async () => {
  const { fitReferences, referenceLimit } = await import('./image-gen.js');
  const refs = ['juniper', 'juniper', 'ivy', 'ivy', 'sam', 'sam', 'rowan', 'rowan'].map((label, i) => ({ label, path: `${label}${i}` }));
  assert.equal(referenceLimit({ visualReferences: { maxItems: 3 } }), 3);
  assert.equal(referenceLimit({ prompt: {} }), null);
  assert.deepEqual(fitReferences(refs, 3).map((r) => r.label), ['juniper', 'ivy', 'sam']);
  assert.deepEqual(fitReferences(refs, 5).map((r) => r.path), ['juniper0', 'ivy2', 'sam4', 'rowan6', 'juniper1']);
  assert.equal(fitReferences(refs, null).length, 8);
  assert.equal(fitReferences(refs, 14).length, 8);
});
