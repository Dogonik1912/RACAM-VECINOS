import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { resolve, extname, sep } from "node:path";
const root=resolve(process.argv[2] || ".");
const mime={".html":"text/html; charset=utf-8",".png":"image/png",".svg":"image/svg+xml",".css":"text/css",".js":"text/javascript"};
createServer(async(req,res)=>{try{const pathname=decodeURIComponent(new URL(req.url,"http://localhost").pathname);const path=resolve(root,"."+pathname);if(path!==root&&!path.startsWith(root+sep))throw new Error("Invalid path");const body=await readFile(path);res.writeHead(200,{"content-type":mime[extname(path)]||"application/octet-stream","cache-control":"no-store"});res.end(body);}catch{res.writeHead(404);res.end("Not found");}}).listen(4173,"127.0.0.1");
