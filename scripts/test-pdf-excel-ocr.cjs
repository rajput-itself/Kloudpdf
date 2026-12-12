// Run with TEST_OCR_MODELS pointing to a directory containing eng.traineddata.
// Use the Node canvas and Tesseract's PNG input adapter for the browser converter.
const path = require('node:path');
const fs = require('node:fs');
if (!process.env.TEST_OCR_MODELS || !fs.existsSync(path.join(process.env.TEST_OCR_MODELS, 'eng.traineddata'))) {
  throw new Error('Set TEST_OCR_MODELS to the local directory containing eng.traineddata.');
}
const {createCanvas,DOMMatrix,ImageData,Path2D}=require('@napi-rs/canvas');
const {PDFDocument}=require('pdf-lib');
const tess=require('tesseract.js');
const original=tess.createWorker;
tess.createWorker=async (language,oem,options)=>{
  const worker=await original(language,oem,{...options,langPath:process.env.TEST_OCR_MODELS,gzip:false,cacheMethod:'none'});
  const recognize=worker.recognize;
  worker.recognize=(canvas,...args)=>recognize(canvas.toBuffer('image/png'),...args);
  return worker;
};
Object.assign(globalThis,{DOMMatrix,ImageData,Path2D});
(async()=>{
 const {extractTablesFromPdf,exportTablesToSpreadsheet}=await import('../node_modules/.cache/pdf-excel-ocr.mjs');
 global.window={devicePixelRatio:1,requestAnimationFrame:setImmediate,cancelAnimationFrame:clearImmediate};
 global.document={createElement(){const c=createCanvas(1,1);c.style={};c.toBlob=fn=>fn(new Blob([c.toBuffer('image/png')]));return c;}};
 const canvas=createCanvas(960,300);const g=canvas.getContext('2d');g.fillStyle='white';g.fillRect(0,0,960,300);
 g.font='32px Arial';g.fillStyle='black';
 const expected=[['Item','Quantity','Price'],['Paper','12','250'],['Toner','25','600']];
 expected.forEach((row,r)=>row.forEach((v,c)=>g.fillText(v,[35,390,780][c],60+r*82)));
 const assert=require('node:assert/strict');
 for(const mixed of [false,true]){
  const pdf=await PDFDocument.create();const p=pdf.addPage([480,260]);
  if(mixed)p.drawText('Inventory report',{x:15,y:235,size:14});
  p.drawImage(await pdf.embedPng(canvas.toBuffer('image/png')),{x:0,y:35,width:480,height:150});
  const data=await extractTablesFromPdf(new File([await pdf.save()],'scan.pdf'),{conversionMode:'auto'});
  console.log(JSON.stringify({mixed,rows:data.tables.map(t=>t.rows),warnings:data.warnings}));
  assert.deepEqual(data.tables.flatMap(t=>t.rows),expected);
  const ExcelJS=require('exceljs');const out=exportTablesToSpreadsheet(data.tables,'xlsx','ocr');
  const wb=new ExcelJS.Workbook();await wb.xlsx.load(await out.blob.arrayBuffer());assert.equal(wb.worksheets[0].getCell('C3').value,600);
 }
})().catch(e=>{console.error(e);process.exitCode=1});
