/* Local EAN-8, EAN-13, UPC-A reader. Also loaded as a classic Web Worker. */
(function () {
  'use strict';
  // Consecutive bar/space widths. G parity is L reversed; R uses L widths.
  const digits = ['3211', '2221', '2122', '1411', '1132', '1231', '1114', '1312', '1213', '3112']
    .map(s => Array.from(s, Number));
  digits.push(...digits.map(widths => widths.slice().reverse()));
  const parities = ['000000','001011','001101','001110','010011','011001','011100','010101','010110','011010'];

  function valid(code) {
    if (typeof code !== 'string' || !/^(?:\d{8}|\d{12,13})$/.test(code)) return false;
    let sum = 0;
    for (let i = code.length - 1, factor = 1; i >= 0; i--, factor = 4 - factor)
      sum += Number(code[i]) * factor;
    return sum % 10 === 0;
  }

  function guard(widths, i, count, average) {
    let total = 0;
    for (let k = 0; k < count; ++k) total += widths[i+k];
    const unit = total / count;
    if (unit < Math.max(1.05, average * .42) || unit > average * 1.7) return 0;
    for (let k = 0; k < count; ++k)
      if (Math.abs(widths[i+k] / unit - 1) > .67) return 0;
    return unit;
  }

  // Fit each digit independently so the module size can vary across a round jar.
  // Allow a small systematic expansion of ink (or glare) at alternating edges.
  function decodeDigits(w, start, step, n, unit) {
    let code = '', parity = '', cost = 0;
    for (let i = 0; i < 2*n; ++i) {
      const k = start + step * (3 + 4*i + (i >= n ? 5 : 0));
      const size = (w[k] + w[k + step] + w[k + 2*step] + w[k + 3*step]) / 7;
      if (size < 1.04 || size < .63*unit || size > 1.58*unit) return null;
      unit = size;
      const a = w[k]/size, b = w[k+step]/size, c = w[k+2*step]/size, d = w[k+3*step]/size;
      let best = .94, index = -1;
      const max = n === 6 && i > 0 && i < 6 ? 20 : 10;
      for (let j = 0; j < max; ++j) {
        const p = digits[j];
        const bias = Math.max(-.26, Math.min(.26, (a+c-p[0]-p[2])*.5));
        const score = (a-p[0]-bias)**2 + (b-p[1]+bias)**2 +
          (c-p[2]-bias)**2 + (d-p[3]+bias)**2 + bias*bias;
        if (score < best) { best = score; index = j; }
      }
      if (index < 0) return null;
      cost += best;
      if (i < n) parity += index >= 10 ? '1' : '0';
      code += index % 10;
    }
    if (cost > 2*n*.32) return null;
    if (n === 6) {
      const first = parities.indexOf(parity);
      if (first < 0) return null;
      code = first + code;
    }
    return valid(code) ? code : null;
  }

  function findCode(runs, length, firstBlack) {
    for (let j = firstBlack; j + 42 < length; j += 2) {
      const startSize = (runs[j]+runs[j+1]+runs[j+2])/3;
      if (startSize < 1.05 || (j && runs[j-1] < startSize*2.35)) continue;
      for (let n = 6; n >= 4; n -= 2) {
        const end = j + 8*n + 10;
        if (end >= length) continue;
        const endSize = (runs[end-2]+runs[end-1]+runs[end])/3;
        if (end + 1 < length && runs[end+1] < endSize*2.35) continue;
        let size = 0;
        for (let k = j; k <= end; ++k) size += runs[k];
        size /= 14*n + 11;
        if (size < 1.22 || !guard(runs,j,3,size) || !guard(runs,end-2,3,size) ||
            !guard(runs,j+3+4*n,5,size)) continue;
        const hit = decodeDigits(runs,j,1,n,startSize) || decodeDigits(runs,end,-1,n,endSize);
        if (hit) return hit;
      }
    }
    return null;
  }

  function decode(data, width, height, light = false) {
    const longest = Math.max(width,height);
    const line = new Float32Array(longest), runs = new Float32Array(longest);
    const blockSize = 24;
    const mins = new Float32Array(Math.ceil(longest/blockSize)), maxes = new Float32Array(mins.length);

    // Per-block local contrast rejects flat areas while following uneven lighting.
    // Interpolate subpixel edge positions, important for small or tilted labels.
    let transitions = 0, signal = false;
    function threshold(count, level) {
      let last = 0, prev = 0, run = 0, firstBlack = 0;
      const blocks = Math.ceil(count/blockSize);
      for (let k = 0; k < blocks; ++k) {
        const left = Math.max(0,k-1), right = Math.min(blocks-1,k+1);
        const low = Math.min(mins[left],mins[k],mins[right]);
        const high = Math.max(maxes[left],maxes[k],maxes[right]);
        const t = high - low < 16 ? -1 : low + (high-low)*level;
        const limit = Math.min(count,(k+1)*blockSize);
        for (let x = k*blockSize; x < limit; ++x) {
          const value = line[x]-t;
          if (!x) firstBlack = value < 0 ? 0 : 1;
          else if ((prev < 0) !== (value < 0)) {
            const edge = x-.5 + prev/(prev-value);
            runs[run++] = edge - last;
            last = edge;
          }
          prev = value;
        }
      }
      transitions = run;
      if (run < 42) return null;
      runs[run++] = count-last;
      return findCode(runs,run,firstBlack);
    }

    function sample(vertical, slope, offset) {
      const length = vertical ? height : width, across = vertical ? width : height;
      const stride = vertical ? width : 1, crossStride = vertical ? 1 : width;
      let count = 0, low = 255, high = 0;
      for (let x = 0, y = offset - slope*length/2; x < length; ++x, y += slope) {
        if (y < 0 || y >= across-1) continue;
        const whole = y|0, mix = y-whole;
        const a = (x*stride + whole*crossStride)*4, b = a + 4*crossStride;
        const value = ((data[a]+2*data[a+1]+data[a+2])*(1-mix) +
          (data[b]+2*data[b+1]+data[b+2])*mix)*.25;
        low = Math.min(low,value);
        high = Math.max(high,value);
        line[count++] = value;
        if (count % blockSize === 0) {
          const block = count/blockSize-1;
          mins[block] = low;
          maxes[block] = high;
          low = 255; high = 0;
        }
      }
      if (count < 82) return null;
      if (count % blockSize) {
        mins[(count/blockSize)|0] = low;
        maxes[(count/blockSize)|0] = high;
      }
      const hit = threshold(count,.5);
      if (transitions >= 6) signal = true;
      if (hit || light || transitions < 32) return hit;
      return threshold(count,.395) || threshold(count,.605);
    }

    // Find local dominant stripe direction with a structure tensor. A barcode
    // may lie anywhere in the frame and be rotated at any in-plane angle.
    function probes(){
      const tile=Math.max(32,Math.min(96,Math.round(Math.min(width,height)/7))), candidates=[];
      const lum=(x,y)=>{const i=(y*width+x)*4;return (data[i]+2*data[i+1]+data[i+2])*.25;};
      for(let y=1;y<height-2;y+=Math.floor(tile/2))for(let x=1;x<width-2;x+=Math.floor(tile/2)){
        let xx=0,yy=0,xy=0,n=0;
        const ex=Math.min(width-1,x+tile),ey=Math.min(height-1,y+tile);
        for(let j=y;j<ey;j+=3)for(let i=x;i<ex;i+=3){
          const gx=lum(i+1,j)-lum(i-1,j),gy=lum(i,j+1)-lum(i,j-1);
          xx+=gx*gx;yy+=gy*gy;xy+=gx*gy;n++;
        }
        const total=xx+yy,coherence=Math.hypot(xx-yy,2*xy)/Math.max(1,total);
        if(n<36||coherence<.50||total/n<280)continue;
        const angle=.5*Math.atan2(2*xy,xx-yy);
        const cx=(x+ex)/2,cy=(y+ey)/2;
        candidates.push({angle,cx,cy,score:coherence*coherence*total/n});
      }
      return candidates.sort((a,b)=>b.score-a.score).slice(0,light?10:28);
    }
    const hits=new Set();
    function check(vertical,slope,offset){
      const code=sample(vertical,slope,offset);
      if(!code)return null;
      if(hits.has(code)||sample(vertical,slope,offset+4)===code||sample(vertical,slope,offset-4)===code)return code;
      hits.add(code);return null;
    }
    // Fast common orientations, then locally inferred angles (including off-centre
    // codes), then a uniform sweep. Always require two distinct scan lines.
    for(const slope of [0,.28,-.28])for(const delta of [0,-.16,.16,-.32,.32,-.44,.44])for(const vertical of [false,true]){
      const hit=check(vertical,slope,(vertical?width:height)*(.5+delta));if(hit)return hit;
    }
    const candidates=probes();
    for(const p of candidates)for(const correction of [0,.10,-.10,.20,-.20]){
      const a=p.angle+correction,cos=Math.cos(a),sin=Math.sin(a),vertical=Math.abs(sin)>Math.abs(cos);
      const slope=vertical?cos/sin:sin/cos;
      const offset=vertical?p.cx-slope*(p.cy-height/2):p.cy-slope*(p.cx-width/2);
      for(const move of [0,-6,6]){const hit=check(vertical,slope,offset+move);if(hit)return hit;}
    }
    if(!signal&&!candidates.length)return null;
    const slopes=light?[.5,-.5,.75,-.75,1,-1]:[.12,-.12,.42,-.42,.58,-.58,.75,-.75,.9,-.9,1,-1];
    const offsets=light?[0,-.2,.2,-.4,.4]:[0,-.05,.05,-.10,.10,-.15,.15,-.20,.20,-.25,.25,-.30,.30,-.35,.35,-.40,.40,-.45,.45];
    for(const slope of slopes)for(const delta of offsets)for(const vertical of [false,true]){
      const hit=check(vertical,slope,(vertical?width:height)*(.5+delta));if(hit)return hit;
    }
    return null;
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = {decode, valid};
    return;
  }
  if (typeof document === 'undefined') {
    self.onmessage = ({data: {pixels,width,height}}) => self.postMessage(decode(pixels,width,height));
    return;
  }

  const workerURL = document.currentScript?.src;
  let reader, worker, workerBlocked = !workerURL || !window.Worker;
  let canvas, context, pending;
  try { reader = new BarcodeDetector({formats:['ean_8','ean_13','upc_a']}); } catch {}

  function close() {
    pending?.finish(null);
    worker?.terminate();
    worker = canvas = context = null;
  }

  // Reuse a single canvas. Transfer its snapshot to the worker without copying.
  // No backlog of stale products, even on a slow phone.
  function read(video) {
    if (pending || video.readyState < 2 || !video.videoWidth || !video.videoHeight)
      return Promise.resolve(null);
    return new Promise(resolve => {
      let timeout;
      const job = pending = {finish(code) {
        if (pending !== job) return;
        pending = null;
        clearTimeout(timeout);
        resolve(code);
      }};
      let width, height;
      try {
        const w = video.videoWidth, h = video.videoHeight;
        const sw=w,sh=h;
        const scale = Math.min(1,1440/Math.max(sw,sh));
        width = Math.round(sw*scale);
        height = Math.round(sh*scale);
        if (!canvas) {
          canvas = document.createElement('canvas');
          context = canvas.getContext('2d',{willReadFrequently:true});
        }
        if (canvas.width !== width) canvas.width = width;
        if (canvas.height !== height) canvas.height = height;
        context.drawImage(video,(w-sw)/2,(h-sh)/2,sw,sh,0,0,width,height);
      } catch { return job.finish(null); }
      function software() {
        if (pending !== job) return;
        clearTimeout(timeout);
        try {
          const pixels = context.getImageData(0,0,width,height).data;
          if (!workerBlocked) {
            try {
              worker ||= new Worker(workerURL);
              worker.onmessage = e => job.finish(e.data);
              worker.onerror = () => {
                if (pending !== job) return;
                workerBlocked = true;
                worker.terminate();
                worker = null;
                software();
              };
              timeout = setTimeout(() => { if (pending === job) close(); }, 1800);
              worker.postMessage({pixels,width,height},[pixels.buffer]);
              return;
            } catch {
              worker?.terminate();
              worker = null;
              workerBlocked = true;
            }
          }
          job.finish(decode(pixels,width,height,true));
        } catch { job.finish(null); }
      }
      if (!reader) return software();
      // A stalled native detector must not stall scanning.
      const fallback = () => {
        if (pending !== job || !reader) return;
        reader = null;
        software();
      };
      timeout = setTimeout(fallback, 75);
      try {
        reader.detect(canvas).then(results => {
          if (pending !== job || !reader) return;
          const codes = new Set(results.map(r => r.rawValue).filter(valid));
          if (codes.size) job.finish(codes.size === 1 ? [...codes][0] : null);
          else software();
        }, fallback);
      } catch { fallback(); }
    });
  }
  async function readFile(file){
    const url=URL.createObjectURL(file);
    try{
      const image=await new Promise((ok,no)=>{const im=new Image();im.onload=()=>ok(im);im.onerror=()=>no(Error('Fotku nelze otevřít.'));im.src=url;});
      const w=image.naturalWidth,h=image.naturalHeight,scale=Math.min(1,1800/Math.max(w,h)),c=document.createElement('canvas');
      c.width=Math.round(w*scale);c.height=Math.round(h*scale);const ctx=c.getContext('2d',{willReadFrequently:true});ctx.drawImage(image,0,0,c.width,c.height);
      const data=ctx.getImageData(0,0,c.width,c.height).data;
      if(reader)try{const results=await reader.detect(c),codes=new Set(results.map(r=>r.rawValue).filter(valid));if(codes.size===1)return [...codes][0];}catch{}
      return decode(data,c.width,c.height);
    }finally{URL.revokeObjectURL(url);}
  }
  window.PantryCodes = {read,readFile,close};
})();
