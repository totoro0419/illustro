// Loaded in the recording page together with the source artwork in fx.js.
// The editor receives a compact plate of distinct source and comparison swatches.
// Never sample the gesture timeline, UI, labels or the pointer into this image.
window.bakeEffectPlate = id => {
  const inputs = [], labels = [], order = [], unique = new Map()
  let backdrop = ''
  function keep(c) {
    const key = c.toDataURL('image/png')
    if (!unique.has(key)) {
      unique.set(key, inputs.length)
      inputs.push(c)
    }
    order.push(unique.get(key))
  }
  if (id === 103) {
    // Only the inward-following gradient, generated from the path in the study.
    geometric(board(960,600).getContext('2d'),id,4,()=>{})
    keep(heart)
  } else if (id === 133 || (id >= 105 && id <= 108)) {
    for (const [source, result] of strokes(id)) {
      keep(source)
      keep(result)
    }
  } else {
    const {src,stack,backing} = samples(id)
    backdrop = backing
    if (id !== 114 && id !== 116) keep(src)
    // A curve and a temperature sweep need only their two extremes and centre.
    const comparisons = id===114 || id===116 ? [stack[0],stack[(stack.length-1)/2],stack.at(-1)] : stack
    for (const [name, comparison] of comparisons) {
      labels.push(name)
      keep(comparison)
    }
  }
  const {width,height}=inputs[0]
  // Transparent gutters keep scaled crops independent. This is an artwork
  // atlas, not a filmstrip. Repeated states refer back to a single tile.
  const cols=height>width ? Math.min(2, inputs.length) : width>height ? 1 : Math.ceil(Math.sqrt(inputs.length))
  const atlas=board(cols*(width+4),Math.ceil(inputs.length/cols)*(height+4))
  const context=atlas.getContext('2d')
  inputs.forEach((c,i)=>{
    if (width!==c.width || height!==c.height) throw Error('inconsistent tile size')
    context.drawImage(c,(i%cols)*(width+4)+2,Math.floor(i/cols)*(height+4)+2)
  })
  return {meta:[width,height,cols,order,backdrop,labels],png:atlas.toDataURL().split(',')[1]}
}
