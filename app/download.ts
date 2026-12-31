export function downloadFile(content: BlobPart, name: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], {type}));
  const a = document.createElement("a");
  a.href=url; a.download=name; document.body.append(a); a.click(); a.remove();
  setTimeout(()=>URL.revokeObjectURL(url), 1000);
}
export function downloadCsv(rows: (string|number|null|undefined)[][], name: string) {
  const csv=rows.map(row=>row.map(v=>{
    let s=String(v??"");
    if(typeof v==="string" && /^[\s]*[=+\-@]/.test(s)) s="'"+s;
    return '"'+s.replaceAll('"','""')+'"';
  }).join(",")).join("\r\n");
  downloadFile("\uFEFF"+csv,name,"text/csv;charset=utf-8");
}
