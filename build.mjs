import {readFileSync,writeFileSync} from 'node:fs';
import {Script} from 'node:vm';
const order=['art','scenery','sprites','extras','frame','audio.js','difficulty','terrain','shooting','engine','mouse-dash','controls'];
const js=order.map(name=>readFileSync(new URL('src/'+name,import.meta.url),'utf8')).join('\n');
new Script(js);
const html=readFileSync(new URL('src/top',import.meta.url),'utf8')+js+readFileSync(new URL('src/bottom',import.meta.url),'utf8');
writeFileSync(new URL('index.html',import.meta.url),html);
console.log('Built index.html, '+Buffer.byteLength(html)+' bytes');
