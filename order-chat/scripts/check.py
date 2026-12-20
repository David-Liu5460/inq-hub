"""Exercise a disposable loopback workspace only. No provider credentials."""
import sys, json, os, uuid, urllib.request, urllib.error, time, pathlib, concurrent.futures
origin = os.environ['PUBLIC_ORIGIN']
assert origin.startswith('http://127.0.0.1:') and os.environ['QA_ONLY']=='disposable'
email=os.environ['ADMIN_EMAIL']
password=os.environ['ADMIN_PASSWORD']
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
if '--persistence' in sys.argv:
    assert a.api('sales/records?kind=order')['Rows'][0]['Paid']==5010
    assert a.api('sales/dashboard')['Groups']
    print('PASS database persistence across restart')
    sys.exit(0)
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
a.login(email,password)
path='sales/records'
def save(kind,title,**extra):
    return a.api(path,{'Op':'save','Row':{'Kind':kind,'Name':title,**extra}})['ID']
def get(k):
    return a.api(path+'?id='+k)['Row']
def act(op,row,code=200,client=a,**extra):
    return client.api(path,{'Op':op,'Row':row,**extra},code=code)
a.api('sales/dashboard')
company='Example '+key()[:5]
lead=save('lead',company,Fields={'姓名':'测试甲','WhatsApp':'1234555'},Email='test@example.invalid',Touch=chat['Contact'])
assert a.api(path+'?duplicate=1234555')['Total']>=1
old=get(lead)
agent.api(path+'?id='+lead,code=403)
act("follow",old,Text="已联系")
assert a.api("sales/activities")["Total"]>0
act("follow",old,409,Text="失效版本")
assert get(lead)['Status']=="跟进中"
customer=act("convert", get(lead))['ID']
assert get(lead)['Status']=="已转化" and get(customer)['Name']==company
assert a.api(path+'?kind=person&customer='+customer)['Total']==1
assert a.api(path+'?touch='+chat['Contact'])['Total']>=3
deal=save('deal','外贸商机',Customer=customer,Amount=26000)
spu=save('spu','产品系列')
sku=save('sku','产品-1',Parent=spu,Amount=12550)
lines=[{'Qty':2,'SKU':sku,'Price':12550}]
qt=save('quote','报价测试',Customer=customer,Parent=deal,Lines=lines)
assert get(qt)['Amount']==25100
act("convert",get(qt),400)
act("save",{**get(qt),'Status':'已接受'})
payload={'Op':'convert','Row':get(qt)}
n=key()
with concurrent.futures.ThreadPoolExecutor(4) as ex:
    orders=list(ex.map(lambda _:a.api(path,payload,n)['ID'],range(4)))
assert len(set(orders))==1
order=orders[0]
act('pay',get(order),400,Amount=25101)
act('pay',get(order),Amount=5010,Text='首笔')
assert get(order)['Paid']==5010
act('archive',get(order),400)
act('archive',get(customer),400)
pool=save('lead','Pool '+key()[:6])
act('pool',get(pool))
assert agent.api(path+'?kind=lead&pool=1')['Total']>0
act('claim',get(pool),client=agent)
assert get(pool)['Owner']==session['Me']
act("save",{**get(pool),"Owner":initial['Me']},403,client=agent)
task=save('task','日历提醒',Due='2027-02-28',Customer=customer)
act("finish",get(task))
assert get(task)['Status']=='已完成'
approval=save('approval','审批测试')
act('approve',get(approval),403,client=agent)
act('approve',get(approval))
assert get(approval)['Status']=='已通过'
n=key()
a.api(path,{'Op':'import','Rows':[{'Kind':'lead','Name':n},{'Kind':'task','Name':'missing date'}]},code=400)
assert not a.api(path+'?q='+n)['Total']
assert any(g['Kind']=='order' and g['Paid']>=5010 for g in a.api('sales/dashboard')['Groups'])
print('PASS CRM scope, follow-up, conversion, SKU, quote, concurrency, order, payment, public pool, calendar, approval, rollback, dashboard')

def relay(token,code):
    payload={'ID':'incoming-01','Subject':'Demo inbound','From':'test@example.invalid','To':email,'Text':'Hello'}
    req=urllib.request.Request(origin+'/hooks/inbound/mail',json.dumps(payload).encode(),{'Authorization':'Bearer '+token,'Content-Type':'application/json'})
    try:resp=urllib.request.urlopen(req,timeout=5)
    except urllib.error.HTTPError as e:resp=e
    assert resp.code==code, resp.code
relay('no access',403)
relay(os.environ["INBOUND_MAIL_KEY"],200)
relay(os.environ["INBOUND_MAIL_KEY"],200)
assert a.api(path+'?kind=mail&pending=1')['Total']==1
incoming=a.api(path+'?kind=mail')['Rows'][0]
agent.api(path+'?id='+incoming['ID'], code=403)
act('readMail',incoming)
assert get(incoming['ID'])['Status']=='待回复'
draft=save('mail','Receipt',Email='someone@example.invalid',Note='test')
assert os.environ['SMTP_ADDR']=='127.0.0.1:1'
act('sendMail',get(draft))
expired=save('lead','退公海测试',Due='2020-01-01')
for _ in range(22):
    if get(expired)['Pool'] and get(draft)['Status']=='发送失败':break
    time.sleep(.5)
assert get(expired)['Pool']
assert get(draft)['Status']=='发送失败'
assert a.api(path+'?kind=order&valid=1')['Total']==1
assert not a.api(path+'?kind=deal&month=1999-01')['Total']
prospect=save('prospect','New')
act('convert',get(prospect))
assert a.api('sales/filing')['Total']==1
agent.api('sales/filing',code=403)
print("PASS mail relay authentication, deduplication, inbox isolation, failed SMTP, scheduled pool, drilldown and filing")
