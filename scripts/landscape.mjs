// A deterministic, local camera-off scene. No photo or third-party request.
export function landscape() {
  let seed = 6871
  const rand = () => ((seed = seed * 16807 % 2147483647) / 2147483647)
  const gradient = (id, colors) => '<linearGradient id="' + id + '" x2="0" y2="1">' +
    colors.map(([n, c]) => '<stop offset="' + n + '" stop-color="#' + c + '"/>').join('') + '</linearGradient>'
  const gradients = gradient('sky', [[0,'73bccb'],[.38,'bfdfd9'],[.7,'ffdfb8'],[1,'ffb889']]) +
    gradient('water', [[0,'ffdaaa'],[.22,'77c5c4'],[.62,'228d9a'],[1,'06445a']]) +
    gradient('m1', [[0,'799faa'],[1,'f6c49d']]) + gradient('m2', [[0,'4e929b'],[1,'b7cbc1']]) +
    gradient('m3', [[0,'27798c'],[1,'80b4b0']]) + gradient('m4', [[0,'116072'],[1,'4a9492']]) +
    gradient('m5', [[0,'0d4b5a'],[1,'216f73']])
  const sky = '<rect width="1200" height="493" fill="url(#sky)"/><circle cx="768" cy="278" r="330" fill="url(#sun)"/>' +
    '<circle cx="768" cy="278" r="64" fill="#fff7d7"/>'
  const ridge = (list, roughness, fill) => {
    const path = []
    const span = (x,y,x2,y2,rough) => {
      if (x2-x < 4) { path.push(Math.round(x)+','+Math.round(y)); return }
      const b = (y+y2)/2+(rand()-.5)*rough
      span(x,y,(x+x2)/2,b,rough*.61)
      span((x+x2)/2,b,x2,y2,rough*.61)
    }
    for (let i=1;i<list.length;i++) span(...list[i-1], ...list[i], roughness)
    return '<path fill="url(#'+fill+')" d="M'+path.join(' ')+' 1200,'+list.at(-1)[1]+'V494H0Z"/>'
  }
  const mountains =
    ridge([[0,216],[180,240],[310,192],[450,267],[538,243],[634,306],[739,353],[912,267],[956,281],[1100,228],[1200,252]],43,'m1') +
    ridge([[0,166],[111,212],[240,277],[346,243],[502,339],[575,325],[770,401],[922,328],[1052,316],[1200,233]],42,'m2') +
    ridge([[0,248],[156,318],[285,289],[444,363],[620,383],[700,429],[900,400],[990,339],[1200,285]],25,'m3') +
    ridge([[0,252],[125,273],[254,363],[374,375],[560,429],[660,459],[820,485],[902,428],[1058,407],[1200,322]],25,'m4') +
    ridge([[0,326],[218,397],[318,435],[490,456],[570,494],[860,494],[950,463],[1090,404],[1200,377]],20,'m5')
  let ripples='', reflection='', birds='', trees=''
  for (let i = 0; i < 360; i++) {
    const n = rand()
    const x = Math.round(rand()*1200), y = Math.round(494+n*300), w = Math.round(8+rand()*90)
    ripples += '<path d="M'+x+' '+y+'h'+w+'" stroke="'+(rand()<.5?'#083d49':'#fffee9')+'" opacity=".'+(rand()<.6?'09':'17')+'"/>'
  }
  for (let i=0;i<84;i++) {
    const n=rand()
    const w=Math.round(4+rand()*65)
    reflection += '<path d="M'+Math.round(768+(rand()-.5)*(35+n*190)-w/2)+' '+Math.round(495+n*190)+'h'+w+'" stroke="#fff5cc" stroke-width="2" opacity="'+(.87-n*.8).toFixed(2)+'"/>'
  }
  for (const [x,y,k] of [[386,155,.9],[459,184,.7],[500,128,.55],[553,174,.42],[423,217,.4]]) {
    birds+='<path transform="translate('+x+' '+y+') scale('+k+')" fill="#184e55" d="M-18 -6Q-8 -7 0 1Q8 -8 20 -7Q7 -4 0 6Q-5 -1 -18 -6"/>'
  }
  for (let side=0;side<2;side++) {
    for (let row=0;row<3;row++) {
      const count = [94,68,31][row]
      const extent = [392,280,182][row] * (side?.83:1)
      const color = ['#10545e','#0b404b','#082e39'][row]
      const base = [505,535,643][row]
      let scene=''
      for (let i=0;i<count;i++) {
        const f=rand()
        const h = (1-f*.79)*((row+1)*73)*(rand()+.7)
        const dx = Math.round(f*extent), dy = Math.round(base-(1-f)*[79,56,88][row]-h)
        scene+='<use href="#pine" transform="translate('+dx+' '+dy+') scale('+(h/100).toFixed(2)+')"/>'
      }
      const path = '<path d="M0 '+(base-[97,68,105][row])+'L'+extent+' '+base+'l28 5H0Z"/>'
      trees += '<g fill="'+color+'" transform="'+(side?'translate(1200 18) scale(-1 1)':'translate(0 0)')+'">'+
        '<g opacity=".24" transform="translate(0 '+(base*2+10)+') scale(1 -1)">'+path+scene+'</g>'+path+scene+'</g>'
    }
  }
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 800" preserveAspectRatio="xMidYMid slice"><defs>'+
    gradients+'<radialGradient id="sun"><stop stop-color="#ffd690"/><stop offset="1" stop-color="#ffdc9f" stop-opacity="0"/></radialGradient>'+
    '<path id="pine" d="M0 0L-5 19L-2 17L-9 33L-4 31L-13 48L-6 45L-17 63L-10 60L-22 80L-13 77L-24 93L-2 90V102H2V90L23 94L12 75L20 78L9 58L16 61L6 42L12 46L4 29L8 32L2 16L5 19Z"/>'+
    '<g id="mountains">'+mountains+'</g></defs>'+sky+birds+'<use href="#mountains"/>'+
    '<rect y="493" width="1200" height="307" fill="url(#water)"/><use href="#mountains" opacity=".37" transform="translate(0 989) scale(1 -1)"/>'+
    ripples+reflection+trees+'</svg>'
}
