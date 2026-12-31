import {existsSync,readFileSync,mkdirSync,writeFileSync} from "node:fs"
import {resolve} from "node:path"
import {spawn,execFileSync} from "node:child_process"
import {randomBytes} from "node:crypto"
import {setTimeout as sleep} from "node:timers/promises"
import EmbeddedPostgres from "embedded-postgres"

const test=process.argv.includes("--test")
const dir=resolve(test?".local/verify":".local/work")
mkdirSync(dir,{recursive:true,mode:0o700})
function key(name){
 const file=resolve(dir,name+".txt")
 if(!existsSync(file))writeFileSync(file,randomBytes(32).toString("hex"),{flag:'wx',mode:0o600})
 return readFileSync(file,"utf8").trim()
}
const port=test?4285:4280, pgport=test?55835:55830
const origin="http://127.0.0.1:"+port
const exe=n=>resolve(dir,n+(process.platform==="win32"?".exe":""))
for(const name of ["server","node","probe"])execFileSync("go",["build","-tags=nomsgpack","-o",exe(name),"./"+name],{stdio:"inherit"})
const password=key("pg"), databaseDir=resolve(dir,"db")
const pg=new EmbeddedPostgres({databaseDir,user:"xpanel",password,port:pgport,authMethod:"scram-sha-256",persistent:true,initdbFlags:["--encoding=UTF8","--locale=C"],postgresFlags:["-h","127.0.0.1","-c","timezone=UTC"],onLog:()=>{},onError:()=>console.error("Database error / 数据库异常")})
if(!existsSync(resolve(databaseDir,"PG_VERSION")))await pg.initialise()
await pg.start()
const children=[]
let closing=false
async function close(status){
 if(closing)return
 closing=true
 for(const child of children.reverse())child.kill()
 await sleep(350)
 if(process.platform==="win32"){
   execFileSync(resolve("node_modules/@embedded-postgres/windows-x64/native/bin/pg_ctl.exe"),["-D",databaseDir,"stop","-m","fast","-w"],{windowsHide:true})
 }else await pg.stop()
 process.exit(status)
}
process.on("SIGINT",()=>close(0))
process.on("SIGTERM",()=>close(0))
function run(name,env){
 const c=spawn(exe(name),[],{windowsHide:true,stdio:"inherit",env:{PATH:process.env.PATH,SystemRoot:process.env.SystemRoot,XP_LOCAL:"1",XP_ORIGIN:origin,...env}})
 c.on("exit",()=>{if(!closing){console.error(name+" stopped");void close(1)}})
 children.push(c)
}
const node=key("agent"),probe=key("probe"),XP_PORT=String(port+1)
run("server",{XP_DB:"postgres://xpanel:"+password+"@127.0.0.1:"+pgport+"/postgres?sslmode=disable&timezone=UTC",XP_SETUP:key("setup"),XP_NODE:node,XP_PROBE:probe,XP_INBOX:resolve(dir,"inbox.txt")})
for(let i=0; i<80; i++){
 if(await fetch(origin+"/health").then(r=>r.ok).catch(()=>false))break
 if(i===79)await close(1)
 await sleep(250)
}
run("node",{XP_NODE:node,XP_PORT,XP_DATA:resolve(dir,"node-state")})
run("probe",{XP_PROBE:probe,XP_PORT})
console.log("用户 / Portal "+origin+"\n管理 / Admin "+origin+"/admin\n本机安装码和测试收件箱 / Setup and inbox files "+dir)
