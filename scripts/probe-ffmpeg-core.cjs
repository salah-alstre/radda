globalThis.self = globalThis;
globalThis.location = {href: "file:///x/"}; 
const path = require('path');
const create = require(path.resolve('node_modules/@ffmpeg/core/dist/umd/ffmpeg-core.js'));
(async () => {
  const lines = [];
  const core = await create({ wasmBinary: require('fs').readFileSync(path.resolve('node_modules/@ffmpeg/core/dist/umd/ffmpeg-core.wasm')), print: (l)=>lines.push(l), printErr: (l)=>lines.push(l), locateFile: (f)=>path.resolve('node_modules/@ffmpeg/core/dist/umd/'+f) });
  core.setLogger && core.setLogger(({message})=>lines.push(message));
  core.exec('-hide_banner','-encoders');
  const want=['libx264','aac','libopus','libwebp','libwebp_anim','png','mjpeg','pcm_s16le','libmp3lame'];
  for (const w of want) console.log(w, lines.some(l=>new RegExp('\\s'+w+'\\s').test(l)));
  lines.length=0; core.reset && core.reset();
  core.exec('-hide_banner','-decoders');
  for (const w of ['hevc','h264','gif','webp','mjpeg','png','aac','opus','mp3','vp9','prores']) console.log('dec',w, lines.some(l=>new RegExp('\\s'+w+'\\s').test(l)));
  lines.length=0; core.reset && core.reset();
  core.exec('-hide_banner','-muxers');
  for (const w of ['mp4','ipod','ogg','opus','webp','image2']) console.log('mux',w, lines.some(l=>new RegExp('\\s'+w+'\\s').test(l)));
})().catch(e=>{console.error('ERR',e)});
