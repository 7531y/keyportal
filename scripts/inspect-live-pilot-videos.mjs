import { readFileSync, writeFileSync, existsSync, mkdirSync, renameSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
const run = process.argv[2] || '20261112-first-live';
if (!['20261112-first-live', '20261112-prepaid-live'].includes(run)) throw new Error('UNKNOWN_PILOT_RUN');
const dir = `D:/CodexData/KeyPortal-Public/live-pilot/${run}`;
const budget = JSON.parse(readFileSync(`${dir}/budget.json`, 'utf8'));
mkdirSync(`${dir}/videos`, { recursive: true });
const results = await Promise.all(budget.attempts.filter(a=>a.resultStatus==='succeeded').map(async attempt => {
  const file = `${dir}/videos/${attempt.sequence}-${attempt.model}.mp4`;
  try {
    if (!existsSync(file)) {
      const response = JSON.parse(readFileSync(`${dir}/responses/${attempt.sequence}.json`, 'utf8'));
      const url = new URL(response.content.video_url);
      if (url.protocol !== 'https:' || url.username || url.password) throw new Error('UNSAFE_RESULT_URL');
      const media = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(120000) });
      if (!media.ok) throw new Error('VIDEO_DOWNLOAD_FAILED');
      const chunks=[];let size=0;
      for await (const chunk of media.body) {size+=chunk.length;if(size>64*1024*1024)throw new Error('VIDEO_TOO_LARGE');chunks.push(chunk);}
      writeFileSync(file+'.tmp',Buffer.concat(chunks));renameSync(file+'.tmp',file);
    }
    const info = JSON.parse(execFileSync('ffprobe.exe',['-v','error','-show_entries','format=duration,size:stream=codec_type,codec_name,width,height,r_frame_rate','-of','json',file],{encoding:'utf8',windowsHide:true}));
    const video=info.streams.find(s=>s.codec_type==='video');
    const duration=Number(info.format.duration);
    const result={sequence:attempt.sequence,model:attempt.model,file,duration,bytes:Number(info.format.size),video,audioStreams:info.streams.filter(s=>s.codec_type==='audio').length,totalTokens:attempt.usage?.total_tokens};
    result.passed = duration>=4.9&&duration<=5.1&&video?.width===1280&&video?.height===720&&result.audioStreams===0;
    return result;
  }catch {return {sequence:attempt.sequence,model:attempt.model,passed:false,error:'DOWNLOAD_OR_MEDIA_VERIFICATION_FAILED'};}
}));
writeFileSync(`${dir}/video-inspection.json`,JSON.stringify(results,null,2));
console.log(JSON.stringify(results));
