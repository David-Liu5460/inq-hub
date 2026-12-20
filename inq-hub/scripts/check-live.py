"""Exercise a disposable loopback workspace only. No provider credentials."""
import json, os, uuid, urllib.request, urllib.error, time, pathlib, concurrent.futures
origin = os.environ['PUBLIC_ORIGIN']
assert origin.startswith('http://127.0.0.1:') and os.environ['MYSQL_DATABASE']=='crm_check'
email=os.environ['ADMIN_EMAIL']
password=pathlib.Path(os.environ['ADMIN_PASSWORD_FILE']).read_text().strip()
def key():return uuid.uuid4().hex
class Client:
    def __init__(self):
        self.c=urllib.request.build_opener(urllib.request.HTTPCookieProcessor())
    def api(self,path,data=None,nonce=None,code=200,source=origin):
        headers={'Origin':source,'Idempotency-Key':nonce or key(),'Content-Type':'application/json'}
        req=urllib.request.Request(origin+'/api/v1/'+path,None if data is None else json.dumps(data).encode(),headers)
        try:resp=self.c.open(req,timeout=10)
        except urllib.error.HTTPError as e:resp=e
        out=json.load(resp)
        assert resp.code==code,(path,resp.code,code,out.get('error') if isinstance(out,dict) else None)
        return out
    def login(self,account,secret):
        return self.api('login',{'Email':account,'Password':secret})
    def cmd(self,path,op,**args):
        return self.api(path,{'Op':op,'Version':self.api("bootstrap")["State"]["Version"],**args})

a=Client()
a.api('bootstrap',code=401)
a.api('login',{},code=403,source='https://invalid.example')
initial=a.login(email,password)
assert not initial['State'].get('Passwords')
ch=initial['State']['Channels'][0]['ID']
assert initial['State']['Channels'][0]['Platform']=='聊天插件'
guest=Client()
widget='widget?id='+ch
guest.api(widget)
thread=key()
message={'Name':'测试访客','Text':thread}
n=key()
def send(_):return guest.api(widget,message,n)
with concurrent.futures.ThreadPoolExecutor(4) as ex: replies=list(ex.map(send,range(4)))
assert all(len(x['Messages'])==1 for x in replies)
guest.api(widget,{'Name':'测试访客','Text':'改动'},n,409)
chat=a.api('inbox')['State']['Chats'][0]
cid=chat['ID']
assert chat['Pending']
a.cmd('messages/notes','note',ID=cid,Text='只给内部')
a.cmd('messages','send',ID=cid,Text='已收到')
msg=guest.api(widget)['Messages']
assert len(msg)==2 and msg[1]['Text']=='已收到'
guest.api(widget,{'Ack':msg[-1]['ID']})
d=a.api('thread?id='+cid)
assert d['Statuses'][0]['Status']=='read'
assert not Client().api(widget)['Messages']
assert a.api('messages?q='+thread)['Total']==1
assert a.api('reports?days=7')['MessagesDay'][-1]['Replies']>0
assert a.api('contacts?group=1&q='+thread)['Total']==0
print('PASS auth, origin, concurrent replay, private notes, website roundtrip, visitor isolation, read status, search, reports')
acct=key()+'@test.invalid'
pwd=key()
a.cmd('members','member',Data={'Name':'客服测试','Email':acct,'Role':'客服','Enabled':True,'Weight':1,'Capacity':3},Text=pwd)
agent=Client()
session=agent.login(acct,pwd)
agent.api('thread?id='+cid,code=403)
agent.api('reports',code=403)
agent.api('operations',code=403)
assert agent.api('messages?q='+thread)['Total']==0
agent.api('messages',{'Op':'send','Version':session['State']['Version'],'ID':cid,'Text':'不可发送'},code=403)
print('PASS member access boundaries')
name=key()
a.cmd("contacts/tags","tag",IDs=[chat["Contact"]],Text=name)
assert a.api('audience?channel='+ch+'&tag='+name)['Count']==0
guest.api(widget,{'Opt':True})
assert a.api('audience?channel='+ch+'&tag='+name)['Count']==1
a.cmd('campaigns','plan',Data={'Name':name,'Text':'订阅内容','Channel':ch,'Tag':name})
plan=next(x for x in a.api("campaigns")["State"]["Campaigns"] if x["Name"]==name)
a.cmd('campaigns/start','schedule',ID=plan['ID'])
for _ in range(24):
    if len(guest.api(widget)['Messages'])==3:break
    time.sleep(.5)
assert guest.api(widget)['Messages'][-1]['Text']=='订阅内容'
assert not a.api("deliveries?id="+plan['ID'])['State']['Deliveries'][0]['Error']
guest.api(widget,{'Opt':False})
assert a.api('audience?channel='+ch+'&tag='+name)['Count']==0
print('PASS opt-in, fanout, delivery, opt-out')
a.cmd('contacts/import','import',Data=[{'Name':name+str(n),'Channel':ch,'Status':'正常','Owner':initial['Me']} for n in range(35)])
page=a.api('contacts?q='+name+'&page=2')
assert page['Total']==36 and len(page['State']['Contacts'])==6
assert a.api('contacts?group=1&q='+name)['Total']==36
p=page['State']['Contacts'][0]
a.cmd('contacts','contact',Data={**p,'Note':'已更新'})
a.api('contacts',{'Op':'contact','Version':page['State']['Version'],'Data':p},code=409)
a.api('logout',{})
a.api('bootstrap',code=401)
print('PASS SQL pagination, grouping, concurrent edit guard, logout')
