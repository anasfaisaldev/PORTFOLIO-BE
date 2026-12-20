import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import { SMTPServer } from 'smtp-server';
import { createApp } from '../src/app.js';
import { readConfig } from '../src/config/env.js';
import { Admin, AdminSession, ContactMessage, Profile, Project } from '../src/models.js';
import { startMailWorker } from '../src/mail.js';

const mongoUri=process.env.TEST_MONGODB_URI;
const certPath=process.env.TEST_SMTP_CERT;
const keyPath=process.env.TEST_SMTP_KEY;
const origin='http://localhost:5173';
const certificateReady=!!certPath&&!!keyPath;
const smtpSecure=process.env.TEST_SMTP_MODE!=='starttls';
async function until<T>(fn:()=>Promise<T|false>,timeout=18000):Promise<T>{
  const end=Date.now()+timeout;
  while(Date.now()<end){const result=await fn();if(result)return result;await delay(250);}
  throw new Error('Timed out waiting for expected state');
}

test('real MongoDB REST API, auth, contact persistence and optional TLS SMTP delivery', {skip:!mongoUri,timeout:90000}, async t=>{
  // Always use a uniquely generated database. Never use or drop an existing application DB.
  await mongoose.connect(mongoUri!,{dbName:'portfolio_test_'+randomUUID().replace(/-/g,''),serverSelectionTimeoutMS:10000});
  t.after(async()=>{await mongoose.connection.dropDatabase();await mongoose.disconnect();});
  await Promise.all([Admin.init(),AdminSession.init(),ContactMessage.init(),Profile.init(),Project.init()]);
  const email='admin@example.test';
  const password='example-test-password-only';
  await Admin.create({email,passwordHash:await bcrypt.hash(password,12)});

  let smtp:SMTPServer|undefined;
  let stopMail:(()=>Promise<void>)|undefined;
  let rejectNext=false;
  const received:string[]=[];
  let smtpPort=465;
  if(certificateReady){
    smtp=new SMTPServer({
      secure:smtpSecure,key:readFileSync(keyPath!),cert:readFileSync(certPath!),authMethods:['PLAIN','LOGIN'],
      onAuth(auth,_session,callback){if(auth.username==='smtp-user'&&auth.password==='smtp-test-password')callback(null,{user:'smtp-user'});else callback(new Error('Incorrect credentials'));},
      onData(stream,_session,callback){
        const chunks:Buffer[]=[];stream.on('data',chunk=>chunks.push(Buffer.from(chunk)));
        stream.on('end',()=>{
          if(rejectNext){rejectNext=false;const error=new Error('Temporary test refusal') as Error & {responseCode:number};error.responseCode=451;callback(error);}
          else{received.push(Buffer.concat(chunks).toString());callback(null,'Accepted for test');}
        });
      },
    });
    await new Promise<void>((resolve,reject)=>{smtp!.once('error',reject);smtp!.listen(0,'127.0.0.1',resolve);});
    smtpPort=(smtp.server.address() as AddressInfo).port;
  }
  const config=readConfig({
    NODE_ENV:'test',MONGODB_URI:mongoUri!,JWT_SECRET:'integration-test-only-secret-do-not-use-1234567890',
    CLIENT_ORIGIN:origin,MAIL_ENABLED:'true',SMTP_HOST:'localhost',SMTP_PORT:String(smtpPort),SMTP_SECURE:String(smtpSecure),
    SMTP_USER:'smtp-user',SMTP_PASS:'smtp-test-password',MAIL_FROM:'sender@example.test',MAIL_TO:'owner@example.test',
  });
  const server=createApp(config).listen(0,'127.0.0.1');
  await new Promise<void>(resolve=>server.once('listening',resolve));
  const base='http://127.0.0.1:'+(server.address() as AddressInfo).port+'/api';
  t.after(async()=>{
    await stopMail?.();
    await new Promise<void>(resolve=>server.close(()=>resolve()));
    if(smtp)await new Promise<void>(resolve=>smtp!.close(()=>resolve()));
  });
  let cookie='';
  async function request(path:string,method='GET',body?:unknown,settings:{cookie?:string;origin?:string;raw?:string}={}){
    const headers:Record<string,string>={Origin:settings.origin??origin};
    if(settings.cookie??cookie)headers.Cookie=settings.cookie??cookie;
    if(body!==undefined||settings.raw!==undefined)headers['Content-Type']='application/json';
    const res=await fetch(base+path,{method,headers,body:settings.raw??(body!==undefined?JSON.stringify(body):undefined)});
    return {status:res.status,data:await res.json(),headers:res.headers};
  }
  await t.test('health, public profile and protected endpoints',async()=>{
    assert.equal((await request('/health')).status,200);
    assert.equal((await request('/projects')).data.length,0);
    assert.equal((await request('/profile')).data.name,'Muhammad Anas');
    assert.equal((await request('/admin/projects')).status,401);
    assert.equal((await request('/missing')).status,404);
  });
  await t.test('unauthorized and valid login, secure cookie boundary, CSRF',async()=>{
    assert.equal((await request('/admin/login','POST',{email,password:'wrong'})).status,401);
    const result=await request('/admin/login','POST',{email,password});
    assert.equal(result.status,200);assert.deepEqual(result.data,{email});
    const header=result.headers.get('set-cookie')!;
    assert.match(header,/HttpOnly/i);assert.match(header,/SameSite=Lax/i);
    assert.doesNotMatch(JSON.stringify(result.data),/token|passwordHash/);
    cookie=header.split(';')[0];
    assert.equal(await AdminSession.countDocuments(),1);
    const me=await request('/admin/me');
    assert.equal(me.data.email,email);
    assert.equal((await request('/admin/profile','PUT',{}, {origin:'https://untrusted.test'})).status,403);
    assert.equal((await request('/admin/projects','POST',{}, {raw:'{bad'})).status,400);
  });
  await t.test('project create, duplicate, patch, edit, order and removal',async()=>{
    const input={title:'Test project',slug:'test-project',category:'Web app',description:'A useful example project.',stack:['React','Node.js'],liveUrl:'https://example.test',githubUrl:'',featured:true,order:5};
    const create=await request('/admin/projects','POST',input);
    assert.equal(create.status,201);
    const id=create.data._id;
    assert.equal((await request('/admin/projects','POST',input)).status,409);
    assert.equal((await request('/admin/projects/invalid','GET')).status,400);
    assert.equal((await request('/projects/test-project')).data._id,id);
    const patch=await request('/admin/projects/'+id,'PATCH',{title:'Patched title'});
    assert.equal(patch.data.featured,true);
    assert.equal(patch.data.order,5);
    assert.equal(patch.data.liveUrl,'https://example.test');
    assert.equal((await request('/admin/projects/'+id,'PUT',{...input,title:'New title'})).data.title,'New title');
    assert.equal((await request('/admin/projects/'+id,'DELETE')).status,200);
    assert.equal((await request('/projects/test-project')).status,404);
    assert.deepEqual((await request('/projects')).data,[]);
  });
  await t.test('profile edits propagate to the public endpoint',async()=>{
    const profile={name:'Example Developer',role:'Full stack developer',location:'Karachi, Pakistan',summary:'Creating reliable full stack applications.'};
    assert.equal((await request('/admin/profile','PUT',profile)).status,200);
    assert.deepEqual((await request('/profile')).data,profile);
  });
  let contactId='';
  await t.test('contact validation, honeypot, persistence, duplicate prevention and rate limit',async()=>{
    const payload={name:'Example Visitor',email:'visitor@example.test',message:'I have a website project inquiry.',website:'',requestId:randomUUID()};
    assert.equal((await request('/contact','POST',{...payload,email:'invalid'})).status,400);
    assert.equal((await request('/contact','POST',{...payload,website:'spam-site'})).status,202);
    assert.equal(await ContactMessage.countDocuments(),0);
    assert.equal((await request('/contact','POST',payload)).status,201);
    assert.equal((await request('/contact','POST',payload)).status,200);
    assert.equal((await request('/contact','POST',{...payload,message:'Different message text.'})).status,409);
    assert.equal((await request('/contact','POST',payload)).status,429);
    assert.equal(await ContactMessage.countDocuments(),1);
    const m=await ContactMessage.findOne();
    assert.equal(m?.mailStatus,'queued');contactId=String(m!._id);
    const inbox=await request('/admin/messages?page=1&limit=20');
    assert.equal(inbox.data.total,1);assert.equal(inbox.data.unread,1);
    assert.equal(inbox.data.items[0].requestId,undefined);
    assert.equal((await request('/admin/messages/'+contactId+'/read','PATCH',{read:true})).data.read,true);
    assert.equal((await request('/admin/messages?page=1&limit=20')).data.unread,0);
    assert.equal((await request('/admin/messages/'+contactId+'/read','PATCH',{read:false})).data.read,false);
  });
  await t.test('mail queue actually sends over authenticated TLS SMTP, retries a temporary refusal, preserves the inquiry',{skip:!certificateReady},async()=>{
    rejectNext=true;
    stopMail=startMailWorker(config);
    await until(async()=>{const m=await ContactMessage.findById(contactId);return m?.mailStatus==='queued'&&m.mailAttempts===1?m:false;});
    assert.equal(received.length,0);
    await ContactMessage.updateOne({_id:contactId},{$set:{nextMailAttemptAt:new Date(0)}});
    await until(async()=>{const m=await ContactMessage.findById(contactId);return m?.mailStatus==='sent'?m:false;});
    assert.equal(received.length,1);
    assert.match(received[0],/From: sender@example.test/i);
    assert.match(received[0],/To: owner@example.test/i);
    assert.match(received[0],/Reply-To: visitor@example.test/i);
    assert.match(received[0],/I have a website project inquiry/);
    const m=await ContactMessage.findById(contactId);
    assert.equal(m?.mailAttempts,2);assert.equal(m?.message,'I have a website project inquiry.');
    await stopMail();stopMail=undefined;
  });
  await t.test('admin retry, deletion and logout revoke server session',async()=>{
    await ContactMessage.updateOne({_id:contactId},{$set:{mailStatus:'failed',mailAttempts:5}});
    assert.equal((await request('/admin/messages/'+contactId+'/retry','POST')).status,200);
    assert.equal((await ContactMessage.findById(contactId))?.mailStatus,'queued');
    assert.equal((await request('/admin/messages/'+contactId,'DELETE')).status,200);
    assert.equal(await ContactMessage.countDocuments(),0);
    const oldCookie=cookie;
    const out=await request('/admin/logout','POST');
    assert.equal(out.status,200);assert.match(out.headers.get('set-cookie')!,/Expires=/i);
    assert.equal(await AdminSession.countDocuments(),0);
    assert.equal((await request('/admin/me','GET',undefined,{cookie:oldCookie})).status,401);
  });
});
