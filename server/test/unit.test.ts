import test from 'node:test';
import assert from 'node:assert/strict';
import nodemailer from 'nodemailer';
import { readConfig } from '../src/config/env.js';
import { contactInput, loginInput, projectInput, profileInput } from '../src/validation.js';
import { buildNotification } from '../src/mail.js';

const config = { NODE_ENV:'test', MONGODB_URI:'mongodb://localhost:27017/test', JWT_SECRET:'test-only-secret-not-for-production-1234567890' };
const project = { title:'Example project',slug:'example-project',category:'Web app',description:'A useful example project.',stack:['React','Node.js','React'],liveUrl:'https://example.com',featured:true,order:1,githubUrl:'' };

test('environment: values validated before startup', () => {
  assert.throws(()=>readConfig({...config,JWT_SECRET:'short'}));
  assert.throws(()=>readConfig({...config,COOKIE_SAME_SITE:'none',COOKIE_SECURE:'false'}));
  assert.throws(()=>readConfig({...config,MAIL_ENABLED:'true'}));
  assert.throws(()=>readConfig({...config,CLIENT_ORIGIN:'https://example.com/path'}));
  assert.throws(()=>readConfig({...config,NODE_ENV:'production'}));
  const env=readConfig({...config,CLIENT_ORIGIN:'http://localhost:5173, http://localhost:4000',MAIL_FROM:'',MAIL_TO:''});
  assert.deepEqual(env.origins,['http://localhost:5173','http://localhost:4000']);
  assert.equal(env.MAIL_ENABLED,false);
});
test('contact: trims fields, validates all inputs and rejects unknown keys', () => {
  const data=contactInput.parse({name:'  Example User  ',email:' example@example.com ',message:' An example message. ',website:''});
  assert.equal(data.name,'Example User');
  assert.equal(data.email,'example@example.com');
  assert.equal(data.message,'An example message.');
  for (const patch of [{name:' '},{email:'bad'},{message:'short'},{message:'x'.repeat(3001)},{requestId:'bad'},{admin:true}]) {
    assert.equal(contactInput.safeParse({...data,...patch}).success,false);
  }
});
test('projects: rejects dangerous and malformed URLs, validates slug, order and stack', () => {
  assert.deepEqual(projectInput.parse(project).stack,['React','Node.js']);
  for(const patch of [{liveUrl:'javascript:alert(1)'},{liveUrl:'not a URL'},{githubUrl:'https://me:password@example.com/'},{slug:'Bad slug'},{order:-1},{stack:[]},{featured:'true'}]) {
    assert.equal(projectInput.safeParse({...project,...patch}).success,false);
  }
  assert.deepEqual(projectInput.partial().parse({title:'New title'}),{title:'New title'});
});
test('login and profile: rejects oversized passwords and invalid profiles', () => {
  assert.equal(loginInput.parse({email:'ADMIN@example.com',password:'test'}).email,'admin@example.com');
  assert.equal(loginInput.safeParse({email:'a@example.com',password:'😀'.repeat(19)}).success,false);
  assert.equal(profileInput.safeParse({name:'Example',role:'Developer',location:'Karachi',summary:'Short'}).success,false);
});
test('mail: fixed recipient, verified sender, reply-to and plain-text user content', async () => {
  const options=buildNotification({MAIL_FROM:'sender@example.com',MAIL_TO:'owner@example.com'}, {_id:'ref',name:'Example User',email:'visitor@example.com',message:'<script>this is literal text</script>'});
  assert.equal(options.from,'sender@example.com');
  assert.equal(options.to,'owner@example.com');
  assert.equal(options.replyTo,'visitor@example.com');
  assert.equal(options.subject,'New portfolio inquiry');
  const transport=nodemailer.createTransport({streamTransport:true,buffer:true,newline:'unix'});
  const result=await transport.sendMail(options);
  const raw=result.message.toString();
  assert.match(raw,/Reply-To: visitor@example.com/i);
  assert.match(raw,/To: owner@example.com/i);
  assert.match(raw,/Content-Type: text\/plain/i);
  assert.match(raw,/<script>this is literal text<\/script>/);
});
