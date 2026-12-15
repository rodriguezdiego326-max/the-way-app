// Offline only. macOS uses the shipping export implementation, Linux uses ffmpeg.
import {execFileSync as run} from 'node:child_process';
import {readFileSync as read,writeFileSync as write} from 'node:fs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {samples} from './sermon-samples.mjs';
import {clips} from './fixtures.mjs';

export function prepareAudio(dir,lang){
  const sample=Buffer.from(read(new URL(lang+'.b64',import.meta.url),'utf8'),'base64');
  assert.equal(createHash('sha256').update(sample).digest('hex'),clips.find(c=>c.lang===lang).hash);
  write(dir+'/sample.m4a',sample);
  const src=read('plugins/sermon-recorder/ios/Sources/SermonRecorderPlugin/SermonTranscriptionParts.swift','utf8');
  if(process.platform==='darwin'){
    const voices=run('/usr/bin/say',['-v','?'],{encoding:'utf8'});
    const voice=voices.split('\n').map(line=>line.match(/^(.+?)\s+(en|es)_\w+\s+#/)).find(m=>m?.[2]===lang);
    if(voice){
      run('/usr/bin/say',['-v',voice[1],'-o','sermon.aiff',samples[lang]],{cwd:dir,timeout:60000});
      console.log(lang,'generated sermon with local system voice');
    }else console.log(lang,'using pinned synthetic speech (no installed voice)');
    // Compile the AVFoundation routines without the Capacitor bridge.
    // Extract only the shared constants and audio export routines: process
    // startup cache handling has its own native qualification.
    const lastConstant='    static let transcriptionMinSplitSeconds: Double = 30';
    const constantsEnd=src.indexOf(lastConstant)+lastConstant.length;
    const exportStart=src.indexOf('    static func exportBoundedParts(');
    assert.ok(constantsEnd>lastConstant.length && exportStart>constantsEnd);
    const swift=src.slice(0,constantsEnd)+'\n'+src.slice(exportStart);
    const standalone=swift.replace('import Capacitor','class SermonRecorderPlugin {}');
    write(dir+'/main.swift',standalone+read(new URL('./LongAudio.swift',import.meta.url),'utf8'));
    run('swift',['main.swift'],{cwd:dir,timeout:120000});
  }else{
    const ff=(...args)=>run('ffmpeg',['-loglevel','error',...args],{cwd:dir,timeout:60000});
    if(lang==='en'){
      write(dir+'/sermon.txt',samples.en);
      ff('-f','lavfi','-i','flite=textfile=sermon.txt:voice=slt','sermon.wav');
    }
    ff('-stream_loop','-1','-i',lang==='en'?'sermon.wav':'sample.m4a','-t','390','-c:a','aac','-b:a','64k','source.m4a');
    for(const [i,start,duration] of [[0,0,363],[1,357,33]]){
      ff('-ss',String(start),'-i','source.m4a','-t',String(duration),'-c','copy','part-'+i+'.m4a');
      const seconds=Number(run('ffprobe',['-v','error','-show_entries','format=duration','-of','csv=p=0','part-'+i+'.m4a'],{cwd:dir}));
      assert.ok(Math.abs(seconds-duration)<0.5);
    }
  }
  return [0,1].map(i=>{
    const bytes=read(dir+'/part-'+i+'.m4a');
    assert.ok(bytes.length>1024&&bytes.length<=5500000);
    return bytes;
  });
}
