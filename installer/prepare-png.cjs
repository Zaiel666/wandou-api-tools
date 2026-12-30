'use strict';
// Run from a checkout with sharp 0.35.3 installed, using Node.js on Windows x64.
// Pass a new, empty staging directory. Copy the resulting resources over the
// program staging tree before finalizing the installer. Never modify the inputs.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const sha=bytes=>require('node:crypto').createHash('sha256').update(bytes).digest('hex');
const entries=[
  [
    "resources/app/assets/creative-styles-grid.png",
    "d97d774ca573677ca085b7a60fe5faba9c0b85a9cd65cf619e354d06b8896636",
    "5a1cc01a281a13c360333987bffa7c870b2768ddd2198090bf345860f28944a2"
  ],
  [
    "resources/app/assets/creative-styles-reference.png",
    "b80085e0429047a05f4523b58c1dfb8fcd8ec5c292efa8b2fe2478d195d5867e",
    "4436c75627f42d8b0b661ded42774d3466662682b21d2e239428d0402bf8b91a"
  ],
  [
    "resources/app/daily-news/assets/newspaper-hero.png",
    "72df6ec5b52c60d76f50db1abe748e00d3d3db89a131e473cad577c924a61c25",
    "4d5809574729764d848bac2cbd7b4d7491cbe334b7795c2fdc39be770aab82f2"
  ],
  [
    "resources/app/stitch/poster-1.png",
    "a57647ed0b1a0095a5b8891f5887c44139e9ee44783e28a67d385a77e49e9043",
    "d569a48b0db8437c4e0d246619a24febed1fbdd2f899cd317224222afad75566"
  ],
  [
    "resources/app/stitch/poster-2.png",
    "879a7d87c6ca303a27bdb25cc22e29e7b09a92ea91e339e39a1ac6f70e79b6d8",
    "12ee5f45e4932d5ed7170a8c4cb3440cd35fcf6689ee5e43a9e012c63f6c54df"
  ],
  [
    "resources/app/stitch/poster-3.png",
    "1da4aaf0ee83781c9f43a9e4e934346932894d85ce83f1f079389a22f692e842",
    "cb9bebc33256ec4c3e40166dc7e15b409e8f2236e6803f40eebbe4dc81d1b36a"
  ],
  [
    "resources/app/stitch/poster-4.png",
    "ddfad2217c6559a4a629310a34de9ff4ad0e22d71fe491e235595595547ebd70",
    "a9ce4b2843350c8668d0eddba11374c216fceb991a3a5368890fd3f5269a53af"
  ]
];
async function build(root,out,sharp){
 assert.equal(sharp.versions.sharp,'0.35.3');assert.equal(sharp.versions.vips,'8.18.3');
 assert.equal(entries.length,7);assert(!fs.existsSync(out),'Use a new output directory');
 const made=[];
 for(const [name,before,after] of entries){
   const input=fs.readFileSync(path.join(root,name));assert.equal(sha(input),before,name);
   const png=await sharp(input).png({compressionLevel:9,adaptiveFiltering:true,palette:false}).toBuffer();
   assert.equal(sha(png),after,name);
   const pixels=b=>sharp(b).ensureAlpha().raw().toBuffer();
   assert((await pixels(input)).equals(await pixels(png)),name);
   const dest=path.join(out,name);fs.mkdirSync(path.dirname(dest),{recursive:true});
   fs.writeFileSync(dest,png,{flag:'wx'});assert.equal(sha(fs.readFileSync(dest)),after);
   made.push({name,after,bytes:png.length});
 }
 return made;
}
module.exports=build;
if(require.main===module){
 assert.equal(process.argv.length,3,'node installer/prepare-png.cjs <new staging directory>');
 build(path.resolve(__dirname,'..'),path.resolve(process.argv[2]),require('sharp'))
   .then(list=>console.log('Verified',list.length,'PNG assets')).catch(e=>{console.error(e.message);process.exitCode=1});
}
