import {mountIsland} from './index.ts';
const volcanic=new URLSearchParams(location.search).get('theme')==='volcano';
const stop=mountIsland(document.getElementById('archipelago')!,'search',undefined,{volcanic});
if(import.meta.hot)import.meta.hot.dispose(stop);
