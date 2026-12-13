// Short, offline encode + decode check for the selected quality. WebCodecs
// implementations and WebRTC call encoders can differ. This is diagnostic only.
const formats = { AV1: 'av01.0.13M.08', H265: 'hvc1.1.6.L153.B0', VP9: 'vp09.00.51.08', H264: 'avc1.640034', VP8: 'vp8' }
const delay = n => new Promise(resolve => setTimeout(resolve,n))
export async function bench(target, codec, abort) {
  const { width, height, fps, mbps } = target
  const config = { codec: formats[codec], width, height, framerate: fps,
    latencyMode: 'realtime', bitrate: mbps*1e6 }
  if (!(await VideoEncoder.isConfigSupported(config)).supported) throw Error('Unavailable')
  const source = new Image()
  source.src = './lake.svg'
  await source.decode()
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d', { alpha:false })
  let error, decoded = 0, actual
  const fail = e => { error = e }
  const decoder = new VideoDecoder({
    output: frame => {
      actual = frame.displayWidth + ' × ' + frame.displayHeight
      decoded++
      frame.close()
    }, error: fail
  })
  const encoder = new VideoEncoder({
    output: (chunk, metadata) => {
      try {
        if (metadata?.decoderConfig) decoder.configure(metadata.decoderConfig)
        decoder.decode(chunk)
      } catch (e) { fail(e) }
    }, error: fail
  })
  const start = performance.now()
  const guard = () => {
    if (abort.aborted || performance.now()-start>12000 || error) throw Error('Could not finish')
  }
  try {
    encoder.configure(config)
    for (let i=0;i<16;i++) {
      guard()
      while (encoder.encodeQueueSize > 1 || decoder.decodeQueueSize > 1) { await delay(12); guard() }
      const dx = Math.round(i*width*.0025)
      ctx.drawImage(source,-dx,0,Math.ceil(width*1.05),height)
      const frame = new VideoFrame(canvas, { timestamp:Math.round(i*1e6/fps) })
      try { encoder.encode(frame,{keyFrame:i===0}) } finally { frame.close() }
    }
    await Promise.race([(async () => { await encoder.flush(); await decoder.flush() })(), delay(12000)])
    guard()
    if (!decoded) throw Error('No frames decoded')
    return { codec, actual, decoded, elapsed:Math.round(performance.now()-start) }
  } finally {
    if (encoder.state !== 'closed') encoder.close()
    if (decoder.state !== 'closed') decoder.close()
    canvas.width = canvas.height = 0
  }
}
