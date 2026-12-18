import {readFileSync} from 'node:fs';
import {readBundle} from '../extensions/text-to-lore/bundle.js';
import {layeredPrompt,eventId,expansionPrompt} from '../extensions/text-to-lore/timeline.js';
export function demo(){
  const {events}=readBundle(readFileSync(new URL('../examples/harbor.json',import.meta.url),'utf8'));
  const scene={year:2024,expanding:eventId(events.find(e=>e.year===2024))};
  return [layeredPrompt(events,scene,[],0,0),expansionPrompt(events,scene)].join('\n\n');
}
