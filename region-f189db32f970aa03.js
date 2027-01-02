// 逆转模型传输时的字节分栏。直接写入最终的 GLB，顶点和索引不经过浮点运算。
function unpackMesh(buffer,surface){
  const data=new DataView(buffer);
  const count=data.getUint32(0,true),bytes=new Uint8Array(buffer,4+12*count);
  const out=new Uint8Array(bytes.length+(surface?surface.byteLength-4:0));
  let offset=0;
  if(surface){
    offset=new DataView(surface).getUint32(0,true);
    out.set(new Uint8Array(surface,4,offset));
    out.set(new Uint8Array(surface,4+offset),offset+bytes.length)
  }
  let pos=0;
  for(let j=4;j<=count*12;j+=12){
    const start=data.getUint32(j,true),len=data.getUint32(j+4,true),stride=data.getUint32(j+8,true);
    if(!stride||!len||len%stride||start<pos||start+len>bytes.length)throw Error('模型分段错误');
    out.set(bytes.subarray(pos,start),pos+offset);
    pos=start;
    for(let k=0;k<stride;k++){
      let v=0;
      for(let i=offset+start+k,end=offset+start+len;i<end;i+=stride){
        v=(v+bytes[pos++])&255;out[i]=v
      }
    }
  }
  out.set(bytes.subarray(pos),offset+pos);
  const glb=new DataView(out.buffer);
  if(glb.getUint32(0,true)!==0x46546c67||glb.getUint32(8,true)!==out.length)throw Error('模型数据不完整');
  return out
}

// 与本地目录共用原有分区文件。HTTP 把原始响应移交给临时线程，
// 不在页面执行大段 Base64，也不在主线程同时保留字符串、压缩包和解压产物。
let source;
function accept({file,body,start,bytes}){
  const prefix='window.streetParts["'+file+'"]="',end='";\n';
  const text=new TextDecoder().decode(body);
  if(!text.startsWith(prefix)||!text.endsWith(end))return false;
  const s=text.slice(prefix.length,-end.length),part=source.subarray(start,start+bytes);
  if(part.length!==bytes||s.length!==4*Math.ceil(bytes/3))return false;
  if(part.setFromBase64){
    const {read,written}=part.setFromBase64(s);
    return read===s.length&&written===bytes
  }
  const raw=atob(s);
  if(raw.length!==bytes)return false;
  for(let i=0;i<bytes;i++)part[i]=raw.charCodeAt(i);
  return true
}
self.onmessage=async({data})=>{
  const {id}=data;
  try{
    if(data.total){
      if(typeof DecompressionStream!=='function'||typeof Blob.prototype.stream!=='function')throw Error();
      source=new Uint8Array(data.total);
      self.postMessage({id,ok:true})
    }else if(data.body){
      let ok=false;
      try{ok=accept(data)}catch(_){}
      self.postMessage({id,ok})
    }else{
      const input=new Blob([source]).stream();
      source=null;
      const bytes=await new Response(input.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
      const model=unpackMesh(bytes).buffer;
      self.postMessage({id,ok:model},[model])
    }
  }catch(_){self.postMessage({id,failed:true})}
};
