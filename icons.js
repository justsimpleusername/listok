'use strict'
const icon=(()=>{
 const paths={
  image:'M3 5q0-2 2-2h14q2 0 2 2v14q0 2-2 2H5q-2 0-2-2ZM3 17l5-5 3 3 5-6 5 5M8 7h.25',
  wave:'M2 10v4m4-8v12m4-15v18m4-13v8m4-11v14m4-9v4',
  attachment:'M9 12l6-6a4 4 0 0 1 5.7 5.6l-8 8a6 6 0 0 1-8.5-8.5l8-8M8 13l-1 1a2 2 0 0 0 2.8 2.9l7-7',
  document:'M5 2h10l5 5v15H4V2h1ZM14 2v6h6M8 13h8M8 17h6',
  lock:'M7 10V7a5 5 0 0 1 10 0v3M5 10h14q2 0 2 2v7q0 2-2 2H5q-2 0-2-2v-7q0-2 2-2ZM12 14v3',
  face:'M3 8V5q0-2 2-2h3M16 3h3q2 0 2 2v3M3 16v3q0 2 2 2h3M16 21h3q2 0 2-2v-3M8 9v1M16 9v1M12 9v4h-1M8.5 15.5q3.5 3 7 0',
  shield:'M12 2q4 3 9 3v6q-1 7-9 11Q4 18 3 11V5Q8 5 12 2ZM8 12l2.5 2.5L16 9',
  search:'M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0ZM16 16l5 5',
  note:'M15 3H6a3 3 0 0 0-3 3v12a3 3 0 0 0 3 3h12a3 3 0 0 0 3-3v-4M18 3l3 3M10 11l9-9 3 3-9 9-4 1z',
  notes:'M6 3H18Q21 3 21 6V18Q21 21 18 21H6Q3 21 3 18V6Q3 3 6 3ZM7 8H17M7 12H17M7 16H13',
  list:'M10 5h11M10 12h11M10 19h11M2 5l1.5 1.5L6 3.5M2 12l1.5 1.5L6 10.5M2 19l1.5 1.5L6 17.5',
  folder:'M2 7V5a2 2 0 0 1 2-2h5l3 3h8a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2ZM2 9h20',
  folders:'M5 6V5Q5 3 7 3h4l3 2h6q2 0 2 2v8M2 9q0-2 2-2h5l3 3h6q2 0 2 2v7q0 2-2 2H4q-2 0-2-2z',
  folderPlus:'M2 7V5a2 2 0 0 1 2-2h5l3 3h8a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2ZM12 10v7m-3.5-3.5h7',
  calendar:'M6 5H18Q21 5 21 8V18Q21 21 18 21H6Q3 21 3 18V8Q3 5 6 5ZM8 3v4M16 3v4M3 10H21M8 14h.4M12 14h.4M16 14h.4M8 17.5h.4M12 17.5h.4',
  settings:'M9.5 4l.7-2h3.6l.7 2 2.2 1.2 2.2-.4 1.9 3.1-1.6 1.8v4.6l1.6 1.8-1.9 3.1-2.2-.4-2.2 1.2-.7 2h-3.6l-.7-2-2.2-1.2-2.2.4-1.9-3.1 1.6-1.8V9.7L3.2 7.9l1.9-3.1 2.2.4ZM15.6 12a3.6 3.6 0 1 1-7.2 0 3.6 3.6 0 0 1 7.2 0',
  sort:'M4 7h3m4 0h9M4 17h9m4 0h3M11 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0M17 17a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
  plus:'M12 5v14M5 12h14',x:'M6 6l12 12M18 6 6 18',check:'M4 12l5 5L20 6',
  pin:'M14 3l7 7-2.5.5-4 4L14 19l-9-9 4.5-.5 4-4zM9.5 14.5 3 21',
  bell:'M4 17h16l-2-4V9a6 6 0 0 0-12 0v4zM10 20q2 2 4 0M12 2V1',
  right:'M9 5l7 7-7 7',back:'M15 5l-7 7 7 7',
  more:'M5 12h.2M12 12h.2M19 12h.2',
  trash:'M3 6h18M6 6l1 14q0 1 1 1h8q1 0 1-1l1-14M9 6V3h6v3m-5 4v7m4-7v7',
  share:'M12 15V2M8 6l4-4 4 4M7 10H4v11h16V10h-3',
  export:'M12 3v12M7 10l5 5 5-5M4 15v5h16v-5',
  undo:'M3 10L8 5m-5 5 5 5m-5-5h11q7 0 7 6t-6 6',
  clock:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM12 7v5l3 2',
  type:'M2 18 8 4l6 14M4 14h8m4 4 3-8 3 8m-5-3h4',
  phone:'M7 2H17Q19 2 19 4V20Q19 22 17 22H7Q5 22 5 20V4Q5 2 7 2ZM11 18.5h2',
  close:'M4 4l16 16M20 4 4 20',drop:'M6 9l6 6 6-6'
 }
 return (id,size=22,fill=false)=>'<svg aria-hidden="true" width="'+size+'" height="'+size+'" viewBox="0 0 24 24" fill="'+(fill?'currentColor':'none')+'" stroke="currentColor" stroke-width="'+(id==='more'?3.5:1.85)+'" stroke-linecap="round" stroke-linejoin="round"><path d="'+paths[id]+'"/></svg>'
})()
