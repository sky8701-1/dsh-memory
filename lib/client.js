// DSH loads this module directly. React comes from the host, no build step or CDN.
window.__ModuleLoader__.load({
  id:'dsh-deepmemory-qq',
  factory(require){
    const {createElement:h,useState,useEffect,useRef}=require('react')
    const ID='deepmemory-qq'
    const tabs={overview:'总览',calendar:'记忆日历',reports:'周期报告',facts:'长期记忆',episodes:'对话记录',context:'上下文管理',settings:'设置与备份'}
    const kinds={day:'日报',week:'周报',month:'月报'}
    const categories=['未分类','基本信息','兴趣偏好','性格习惯','重要经历','人际关系','长期目标','项目记忆','约定事项','互动记忆']
    const states={active:'已启用',paused:'已暂停',running:'整理中',unavailable:'服务不可用',missing:'未找到任务',mismatch:'任务目标不符',ended:'已结束'}
    const paths={
      layers:'M12 3 2 8l10 5 10-5z M2 12l10 5 10-5 M2 16l10 5 10-5',
      plus:'M5 12h14M12 5v14', prev:'m14 6-6 6 6 6',next:'m10 6 6 6-6 6',close:'M6 6l12 12M6 18 18 6',
      refresh:'M20 11a8 8 0 1 0-2 6M20 4v7h-7',clock:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v5l3 2',
      message:'M5 4h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-5 3v-3a2 2 0 0 1-1-2V6a2 2 0 0 1 2-2ZM7 9h10M7 13h6',
      report:'M5 3h10l4 4v14H5zM14 3v5h5M9 12h6M9 16h4',
      calendar:'M4 5h16v16H4zM8 3v4m8-4v4M4 10h16M8 14h2m4 0h2m-8 3h2',
      edit:'M4 16 16 4l4 4-12 12H4zM13 7l4 4',
      pin:'M8 3h8l-1 7 4 4H5l4-4zM12 14v7',trash:'M4 6h16M9 3h6M6 6l1 15h10l1-15M10 10v7M14 10v7',
      search:'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0M15 15l6 6',
      archive:'M3 4h18v5H3zM5 9v11h14V9m-9 4h4',play:'M7 4v16l13-8z'
    }
    function icon(name,size=16){
      return h('svg',{width:size,height:size,viewBox:'0 0 24 24',fill:'none',stroke:'currentColor',strokeWidth:1.8,strokeLinecap:'round',strokeLinejoin:'round','aria-hidden':true},h('path',{d:paths[name]}))
    }
    const css=`
.m4{--bg:#f6f8fa;--paper:#fff;--ink:#192632;--sub:#607180;--line:#e1e6ec;--sea:#087967;--light:#e3f4ed;--bar:#149884;--blue:#6086de;--red:#bd3c40;--fade:#f0f3f6;color-scheme:light;container-type:inline-size;flex:1;height:100%;width:100%;min-height:0;min-width:0;overflow:auto;background:var(--bg);font:14px/1.55 -apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;color:var(--ink);text-align:left;overflow-wrap:anywhere}
body[data-ds-dark-theme] .m4{--bg:#171a1f;--paper:#20252c;--ink:#edf1f6;--sub:#abb8c7;--line:#353c46;--sea:#74dfcb;--light:#183d39;--bar:#39bba6;--blue:#86a5f3;--red:#f79091;--fade:#2a3039;color-scheme:dark}
.m4 *{box-sizing:border-box}
.m4 .shell{max-width:1240px;padding:30px 36px 55px;margin:auto}
.m4 .row,.m4 .split,.m4 .actions,.m4 .tools{display:flex;align-items:center;gap:10px;min-width:0}
.m4 .split{justify-content:space-between;flex-wrap:wrap}
.m4 .actions,.m4 .tools{flex-wrap:wrap;gap:8px}
.m4 .grow{flex:1;min-width:0}
.m4 h1,.m4 h2,.m4 h3,.m4 p{margin:0;font-weight:inherit;color:inherit}
.m4 h1{font-size:23px;font-weight:680;letter-spacing:.02em}
.m4 h2{font-size:16px;font-weight:650}
.m4 h3{font-size:14px;font-weight:620}
.m4 .hint,.m4 small{font-size:12px;color:var(--sub)}
.m4 button,.m4 input,.m4 textarea,.m4 select{font:inherit;font-size:13px;color:inherit;border:1px solid var(--line);border-radius:8px;background:var(--paper);padding:8px 11px;margin:0;min-width:0}
.m4 button{display:inline-flex;align-items:center;justify-content:center;gap:6px;cursor:pointer;white-space:nowrap;line-height:20px;transition:background .14s,color .14s}
.m4 button:hover:not(:disabled){background:var(--fade);color:var(--sea)}
.m4 button:disabled{opacity:.48;cursor:not-allowed}
.m4 button.primary,.m4 button.primary:hover:not(:disabled){background:#087967;border-color:#087967;color:white}
.m4 button.primary:hover:not(:disabled){background:#056353}
.m4 button.plain,.m4 button.link{background:transparent;border-color:transparent;color:var(--sub);padding:5px 7px}
.m4 button.link,.m4 .accent{color:var(--sea)}
.m4 button.danger,.m4 .danger{color:var(--red)}
.m4 button.erase{background:#b72932;border-color:transparent;color:white}
.m4 :focus-visible{outline:2px solid var(--sea);outline-offset:2px}
.m4 .nav{display:flex;gap:26px;overflow:auto;margin:20px 0 23px;border-bottom:1px solid var(--line);scrollbar-width:thin}
.m4 .nav button{border-radius:0;padding:10px 1px 12px;border:0;border-bottom:2px solid transparent;font-size:14px;flex-shrink:0}
.m4 .nav button.active{color:var(--sea);font-weight:650;border-color:var(--sea)}
.m4 .metrics,.m4 .grid,.m4 .pair{display:grid;gap:16px;grid-template-columns:repeat(4,minmax(0,1fr))}
.m4 .grid{grid-template-columns:minmax(0,1.75fr) minmax(300px,1fr);align-items:start}
.m4 .pair{grid-template-columns:repeat(2,minmax(0,1fr));align-items:start}
.m4 .stack{display:grid;gap:16px;min-width:0}
.m4 .card{border-radius:14px;border:1px solid var(--line);padding:20px;background:var(--paper);min-width:0;box-shadow:0 2px 3px #233b5605}
.m4 .metric{padding:17px 20px;border-radius:14px;justify-content:space-between;text-align:left;white-space:normal}
.m4 .num{display:block;font-size:27px;font-weight:650;font-variant-numeric:tabular-nums;line-height:1.35;margin-top:6px}
.m4 .symbol{display:inline-flex;align-items:center;justify-content:center;width:38px;height:38px;border-radius:12px;background:var(--light);color:var(--sea);flex-shrink:0}
.m4 .metric:nth-child(2) .symbol{color:#668ce7;background:#638af121}
.m4 .metric:nth-child(3) .symbol{color:#c38b36;background:#eda63820}
.m4 .metric:nth-child(4) .symbol{color:#9771d6;background:#9672db21}
.m4 .pill{display:inline-flex;align-items:center;gap:4px;padding:3px 8px;border-radius:6px;background:var(--fade);font-size:12px;color:var(--sub)}
.m4 .pill.good,.m4 .active{background:var(--light);color:var(--sea)}
.m4 .dot{display:inline-block;width:9px;height:9px;border-radius:3px;margin-right:6px;background:var(--bar)}
.m4 .dot.blue{background:var(--blue)}
.m4 .chart{display:flex;position:relative;gap:4px;height:172px;margin:25px 0 26px 33px;background:linear-gradient(var(--line) 1px,transparent 1px) 0 0 / 100% 50%;border-bottom:1px solid var(--line)}
.m4 .tick{position:absolute;right:calc(100% + 8px);white-space:nowrap;font-size:11px;color:var(--sub);transform:translateY(50%)}
.m4 button.col{position:relative;display:flex;flex-direction:column-reverse;align-items:center;justify-content:flex-start;gap:0;height:100%;flex:1;padding:0;border:0;background:none;border-radius:4px}
.m4 .bar{width:60%;max-width:32px;background:var(--bar);border-radius:4px 4px 0 0}
.m4 .bar.f{background:var(--blue)}
.m4 .x{position:absolute;top:calc(100% + 5px);color:var(--sub);font-size:11px}
.m4 .col .tip{display:none;position:absolute;bottom:65%;padding:6px 10px;background:var(--ink);color:var(--paper);border-radius:7px;z-index:3;font-size:12px}
.m4 .col:hover .tip,.m4 .col:focus-visible .tip{display:block}
.m4 .col:nth-child(-n+6) .tip{left:0}.m4 .col:nth-last-child(-n+3) .tip{right:0}
.m4 .line{padding:14px 0;border-bottom:1px solid var(--line)}
.m4 .line:last-child{padding-bottom:0;border-bottom:0}
.m4 .body{white-space:pre-wrap;line-height:1.8;overflow-wrap:anywhere;margin-top:7px}
.m4 .excerpt{overflow:hidden;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical}
.m4 .pad{padding:12px;background:var(--bg);border-radius:9px}
.m4 .space{margin-top:15px}
.m4 .empty{padding:38px 14px;text-align:center;color:var(--sub);font-size:13px}
.m4 .label{display:grid;gap:6px;color:var(--ink);font-size:13px;min-width:0}
.m4 .label input,.m4 .label textarea,.m4 .label select{width:100%;padding:9px 11px}
.m4 textarea{resize:vertical;min-height:80px}
.m4 input[type=checkbox]{width:16px;height:16px;accent-color:var(--sea)}
.m4 .tools .search{display:flex;align-items:center;gap:4px;border:1px solid var(--line);background:var(--paper);border-radius:8px;padding:0 10px;flex:1;min-width:170px;color:var(--sub)}
.m4 .search input{width:100%;padding:8px 4px;border:0;color:var(--ink)}
.m4 .week{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:5px;text-align:center}
.m4 .week button{display:flex;flex-direction:column;gap:4px;padding:9px 2px;color:var(--ink);height:65px;border-color:transparent}
.m4 .week .has{background:var(--light);color:var(--sea)}
.m4 .week .chosen{background:var(--sea);color:var(--paper);border-color:var(--sea)}
.m4 .week .chosen small{color:inherit}
.m4 .week .today{box-shadow:inset 0 0 0 1px var(--sea)}
.m4 dialog{background:var(--paper);color:var(--ink);padding:23px;border:1px solid var(--line);border-radius:16px;width:min(540px,94vw);max-height:85dvh;overflow:auto;box-shadow:0 22px 80px #081b3733;margin:auto}
.m4 dialog::backdrop{background:#0d1c2e66;backdrop-filter:blur(2px)}
.m4 .notice{display:flex;align-items:center;justify-content:space-between;gap:10px;background:var(--light);color:var(--sea);padding:9px 14px;border-radius:10px;margin-bottom:15px}
.m4 .notice.error{color:var(--red);background:#d6424215}
.m4 .clip{max-height:360px;overflow:auto}
.m4 .muted{color:var(--sub)}
.m4 .budget{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px}
.m4 progress{width:100%;height:9px;accent-color:var(--bar)}
.m4 .session{overflow-wrap:anywhere;grid-template-columns:minmax(0,1fr);gap:10px}
@container (max-width:920px){
.m4 .shell{padding:22px 18px}.m4 .metric{padding:14px}.m4 .metric .symbol{width:30px;height:30px}
.m4 .grid,.m4 .pair{grid-template-columns:1fr}.m4 .metrics{gap:10px}.m4 .nav{gap:20px}
}
@container (max-width:670px){
.m4 .shell{padding:16px 12px}.m4 .card{padding:15px}.m4 .metrics{grid-template-columns:repeat(2,minmax(0,1fr))}
.m4 .nav{gap:17px;margin:12px 0 15px}.m4 .num{font-size:23px}.m4 h1{font-size:20px}
.m4 .col:nth-of-type(even) .x,.m4 .version{display:none}.m4 .stack,.m4 .pair,.m4 .grid{gap:12px}
.m4 .chart{height:140px}.m4 .row{gap:6px}.m4 .week{gap:2px}.m4 .week button{height:53px}
}
@container (max-width:480px){
.m4 .nav{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:0 7px}
.m4 .nav button{padding:8px 1px}.m4 .week button small{font-size:10px}
.m4 .chart{margin-left:23px;gap:2px}.m4 .x{font-size:10px}
}`
    const div=(className,...children)=>h('div',{className},...children)
    const title=text=>h('h2',null,text)
    const hint=text=>div('hint',text)
    const pill=(text,good=false)=>h('span',{className:good?'pill good':'pill'},text)
    const empty=text=>div('empty',text)
    const button=(text,onClick,name='',className='',props={})=>h('button',{type:'button',onClick,className,...props},name&&icon(name),text)
    const action=(text,name,fn,cls='')=>button('',fn,name,'plain '+cls,{title:text,'aria-label':text})
    const field=(text,control)=>h('label',{className:'label'},text,control)
    const check=(text,value,fn,disabled=false)=>h('label',{className:'row'},h('input',{type:'checkbox',checked:value,disabled,onChange:e=>fn(e.target.checked)}),text)
    function select(label,value,map,fn){
      return h('select',{'aria-label':label,value,onChange:e=>fn(e.target.value)},Object.entries(map).map(([k,v])=>h('option',{key:k,value:k},v)))
    }
    function stamp(ts,zone){
      if(!ts) return '暂无记录'
      return new Date(ts).toLocaleString('zh-CN',{timeZone:zone,month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false})
    }
    async function api(action,params={}){
      const response=await fetch('/api/deepmemory-qq/panel',{method:'POST',cache:'no-store',credentials:'same-origin',
        headers:{'content-type':'application/json','x-dsh-memory':'panel'},body:JSON.stringify({...params,action})})
      const data=await response.json().catch(()=>null)
      if(!response.ok || !data) throw Error(data?.error||'无法连接管理服务，请确认 DSH 登录状态及插件加载情况')
      return data
    }
    function useData(action,params,rev){
      const key=JSON.stringify([action,params])
      const [state,set]=useState({})
      useEffect(()=>{
        let current=true
        api(action,params).then(data=>{if(current)set({key,data})},err=>{if(current)set({key,error:err.message})})
        return ()=>{current=false}
      },[key,rev])
      if(state.key!==key) return {pending:empty('正在读取记忆…')}
      if(state.error) return {pending:div('notice error',state.error)}
      return state
    }
    function Chart({trend,go,usage=false}){
      const rows=trend.map(d=>({...d,a:usage?d.input+d.cache:d.qq,b:usage?d.output:d.feishu}))
      const [left,right]=usage?['输入含缓存','输出']:['QQ','飞书']
      const max=Math.max(2,...rows.map(d=>d.a+d.b))
      const top=Math.ceil(max/2)*2
      const tick=n=>n>=1000000?+(n/1000000).toFixed(1)+'M':n>=1000?+(n/1000).toFixed(1)+'k':n
      const legend=(label,blue)=>h('span',{className:'hint'},h('i',{className:'dot'+(blue?' blue':'')}),label)
      return div('card',div('split',title(usage?'近 14 天 Token 用量':'近 14 天对话量'),div('row',legend(left),legend(right,true))),
        div('chart',[0,50,100].map(n=>h('span',{className:'tick',key:n,style:{bottom:n+'%'}},tick(top*n/100))),
          rows.map(d=>{
            const date=d.day.slice(5).replace('-','/')
            const tip=date+' · '+left+' '+d.a+' / '+right+' '+d.b
            return h('button',{key:d.day,className:'col','aria-label':tip,onClick:()=>go('calendar',d.day)},
              h('span',{className:'bar',style:{height:(d.a/top*100)+'%',borderRadius:d.b?0:undefined}}),
              h('span',{className:'bar f',style:{height:(d.b/top*100)+'%'}}),
              h('span',{className:'x'},date),h('span',{className:'tip'},tip))
          })))
    }
    function Overview({data:d,go,open,busy}){
      const metrics=[['长期记忆',d.facts,'layers','facts'],['对话消息',d.episodes,'message','episodes'],
        ['周期报告',d.reports,'report','reports'],['有记录的天数',d.days,'calendar','calendar']]
      const {task,pending}=d
      const taskState=states[task.state]||'待确认'
      return div('stack',
        div('metrics',metrics.map(([label,n,i,tab])=>h('button',{className:'metric',key:label,onClick:()=>go(tab)},
          div('',hint(label),h('strong',{className:'num'},n.toLocaleString())),div('symbol',icon(i,21))))),
        div('grid',
          div('stack',h(Chart,{trend:d.trend,go}),
            div('card',div('split',title('记忆速览'),button('查看全部',()=>go('facts'),'next','link')),
              d.highlights.length?d.highlights.map(f=>h('div',{className:'line',key:f.id},
                div('split',div('actions',f.pinned&&icon('pin'),h('h3',null,f.subject),pill(f.category)),action('查看来源与历史','clock',()=>open('history',f))),
                div('body excerpt',f.text))):empty('还没有长期记忆。可以手动新建，或等待首次周期整理。'))),
          div('stack',
            div('card',div('split',title('消息采集'),button('设置',()=>go('settings'),'','link')),
              Object.entries(d.channels).map(([key,c])=>h('div',{className:'line',key},
                div('split',div('row',h('i',{className:'dot'+(key==='feishu'?' blue':'')}),h('h3',null,key==='qq'?'QQ':'飞书')),
                  pill(!c.enabled?'未配置':!c.count||(key==='feishu'&&!c.verified)?'待验证':'已有采集',c.enabled&&!!c.count&&(key==='qq'||!!c.verified))),
                div('split space',hint('累计 '+c.count+' 条'),hint(stamp(c.last,d.zone))))),
              div('split space','实时共享',pill(d.realtime?'已开启':'已关闭',d.realtime))),
            div('card',div('split',title('定时整理'),pill(taskState,task.state==='active')),
              div('space',hint((task.time?'每天 '+task.time.slice(0,5):'未读取到时间')+' · '+d.zone)),
              div('pad space',pending?kinds[pending.kind]+' · '+pending.start+' 待整理':'暂无到期的整理任务',
                hint('最近提交  '+stamp(d.lastCommit,d.zone))),
              div('split space',button('查看报告',()=>go('reports'),'','link'),
                button('立即整理',()=>open('run'),'play','',{disabled:busy||!pending||task.state!=='active'}))))))
    }
    function Calendar({data:d,day,go,rev}){
      const selected=day||d.today
      const month=selected.slice(0,7)
      const {data,pending}=useData('calendar',{month},rev)
      const choose=date=>go('calendar',date)
      const first=new Date(month+'-01T00:00Z')
      const offset=(first.getUTCDay()+6)%7
      const move=n=>{
        const date=new Date(first)
        date.setUTCMonth(date.getUTCMonth()+n)
        choose(date.toISOString().slice(0,10))
      }
      const item=data?.days.find(x=>x.day===selected)
      return div('pair',div('card',
        div('split',title(month.replace('-',' 年 ')+' 月'),div('actions',action('上个月','prev',()=>move(-1)),button('今天',()=>choose(d.today)),action('下个月','next',()=>move(1)))),
        pending||div('week space',Array.from('一二三四五六日',x=>h('small',{key:x},x)),
          Array.from({length:offset},(_,i)=>h('span',{key:i})),
          data.days.map(({day,count,report})=>h('button',{key:day,type:'button','aria-label':day+' · '+count+' 条','aria-pressed':selected===day,
            className:[count?'has':'',day===d.today?'today':'',day===selected?'chosen':''].join(' '),onClick:()=>choose(day)},
            Number(day.slice(-2)),h('small',null,(report?'● ':'')+(count?count+'条':''))))),
        div('space',hint('数字为当日消息量，圆点表示已生成日报。'))),
        div('card',div('split',title(selected),pill((item?.count??0)+' 条消息')),
          div('space',h('h3',null,'当日日报')),
          pending|| (item?.report?div('body',item.report):empty(item?.count?'当日尚未生成日报':'当天没有采集记录')),
          item?.count>0&&button('查看当天对话',()=>go('episodes',selected),'message','link space')))
    }

    function FactRow({item:f,open,mutate,busy,zone}){
      return div('line',
        div('split',div('actions',f.pinned&&pill('已置顶',true),h('h3',null,f.subject),pill(f.category)),
          div('actions',
            action(f.pinned?'取消置顶':'置顶','pin',()=>!busy&&mutate('save',{...f,pinned:!f.pinned},f.pinned?'已取消置顶':'已置顶'),f.pinned?'accent':''),
            action('编辑','edit',()=>open('edit',f)),action('删除','trash',()=>open('delete',f),'danger'))),
        div('body',f.text),
        div('split',hint('更新于 '+stamp(f.updated,zone)),button('来源与历史',()=>open('history',f),'clock','link')))
    }
    function Report({item:r,go}){
      const last=new Date(Date.parse(r.end)-86400000).toISOString().slice(0,10)
      return h('details',{className:'line'},
        h('summary',{style:{cursor:'pointer'}},' ',pill(kinds[r.kind],true),'  ',r.kind==='day'?r.start:r.start+' 至 '+last),
        div('body',r.body),
        r.kind==='day'&&button('查看当日对话',()=>go('episodes',r.start),'message','link space'))
    }
    function Episode({item:r,zone,go}){
      return div('line',div('split',div('actions',pill(r.channel==='feishu'?'飞书':r.isGroup?'QQ 群聊':'QQ 私聊',r.role==='user'),
        h('h3',null,r.role==='user'?'本人':'助手')),button(r.day+' '+stamp(r.at,zone).slice(-5),()=>go('calendar',r.day),'','plain')),
        div('body clip',r.text))
    }
    function Records(props){
      const {tab,day,rev,data:d}=props
      const [filters,set]=useState({page:1,q:'',day:day||''})
      const [draft,search]=useState('')
      const {data,pending}=useData(tab,filters,rev)
      const update=patch=>set(f=>({...f,...patch,page:1}))
      useEffect(()=>{
        const t=setTimeout(()=>{if(filters.q!==draft) update({q:draft})},220)
        return ()=>clearTimeout(t)
      },[draft])
      useEffect(()=>{
        if(data && filters.page>Math.max(1,data.pages)) update({})
      },[data])
      const Row=tab==='facts'?FactRow:tab==='reports'?Report:Episode
      const choices=[...new Set([...categories,...(data?.categories||[]),filters.category].filter(Boolean))]
      return div('card',
        div('tools',
          h('label',{className:'search'},icon('search'),h('input',{type:'search',placeholder:'搜索'+tabs[tab],value:draft,maxLength:120,onChange:e=>search(e.target.value)})),
          tab==='facts'&&select('分类',filters.category||'',{'':'全部分类',...Object.fromEntries(choices.map(c=>[c,c]))},category=>update({category})),
          tab==='facts'&&check('仅置顶',!!filters.pinned,pinned=>update({pinned})),
          tab==='episodes'&&select('平台',filters.channel||'',{'':'全部平台',qq:'QQ',feishu:'飞书'},channel=>update({channel})),
          tab==='reports'&&select('报告类型',filters.kind||'',{'':'全部周期',...kinds},kind=>update({kind})),
          tab!=='facts'&&h('input',{type:'date','aria-label':'按日期筛选',value:filters.day,onChange:e=>update({day:e.target.value})}),
          button('重置',()=>{set({page:1,q:'',day:''});search('')},'','plain')),
        pending||div('space',hint('共 '+data.total+' 条'+(tab==='reports'?' · 点击日期展开全文':'')),
          data.items.length?data.items.map(r=>h(Row,{...props,zone:d.zone,item:r,key:r.id||r.kind+r.start})):empty('没有符合条件的记录'),
          data.pages>1&&div('split space',hint('第 '+data.page+' / '+data.pages+' 页'),div('actions',
            button('上一页',()=>set({...filters,page:data.page-1}),'prev','',{disabled:data.page<=1}),
            button('下一页',()=>set({...filters,page:data.page+1}),'next','',{disabled:data.page>=data.pages})))))
    }

    function Edit({item:f,mutate,busy}){
      const [form,set]=useState(f||{subject:'',text:'',category:'未分类',pinned:false})
      function input(name,max,extra={}){
        return {value:form[name],required:true,maxLength:max,onChange:e=>set({...form,[name]:e.target.value}),...extra}
      }
      return h('form',{className:'stack space',onSubmit:e=>{e.preventDefault();mutate('save',form,'长期记忆已保存')}},
        field('主题',h('input',input('subject',70,{placeholder:'例如，常用饮品'}))),
        field('内容',h('textarea',input('text',400,{'aria-label':'内容',rows:5,placeholder:'填写已经确认的事实'}))),
        field('分类',h('input',input('category',24,{list:'m4-categories',placeholder:'选择或输入分类'}))),
        h('datalist',{id:'m4-categories'},categories.map(c=>h('option',{key:c,value:c}))),
        check('置顶，优先用于私聊召回',form.pinned,pinned=>set({...form,pinned})),
        h('button',{type:'submit',className:'primary',disabled:busy},'保存记忆'))
    }
    function History({item,zone}){
      const {data,pending}=useData('history',{id:item.id},0)
      if(pending) return pending
      return div('space',h('h3',null,item.subject),
        data.items.length?data.items.map(row=>h('div',{className:'line',key:row.seq},
          div('split',pill(row.report==='manual'?'手动维护':kinds[row.report.split(':')[0]]+' · '+row.observed,true),
            hint('记录于 '+new Date(row.created).toLocaleString('zh-CN',{timeZone:zone}))),
          row.subject_label!==item.subject&&div('space',hint('当时的主题 · '+row.subject_label)),
          div('body',row.body),row.evidence&&div('pad space',hint('引用原话'),div('body',row.evidence),
            row.sources.length>1&&hint('有多个匹配，最多列出 5 条，无法确定唯一来源。'),
            row.sources.map(source=>h('details',{key:source.id,className:'space'},
              h('summary',{style:{cursor:'pointer'}},source.channel==='qq'?'QQ':'飞书',' · ',stamp(source.at,zone),' · 原文片段'),
              div('body',source.text)))))):empty('暂无修订记录'))
    }
    function Delete({item,mutate,busy}){
      const {data,pending}=useData('previewDelete',{id:item.id,updated:item.updated},0)
      const [wipe,toggle]=useState(false)
      if(pending) return pending
      const locked=data.shared||data.ambiguous||!data.messages
      return div('stack space',h('p',null,'将移除「'+item.subject+'」及修订历史。该主题在今天及之前的材料中不会被自动重新提取。'),
        div('pad',hint('仅删除长期记忆时，原始对话和报告仍可查询。')),
        data.ambiguous||data.shared?hint('部分原话有多个匹配或被其他记忆引用，无法联动清除。'):
          data.messages>0&&check('同时删除相关的 '+data.messages+' 条消息和 '+data.reports+' 份报告',wipe,toggle),
        wipe&&hint('清除包括关联回复。剩余材料会重新整理，原有备份和 DSH 历史不变。'),
        button('确认删除',()=>mutate('delete',{id:item.id,updated:item.updated,confirm:data.confirm,withSources:!locked&&wipe},'记忆已删除'),'trash','erase',{disabled:busy}))
    }

    const reasons={daily:'跨日',tokens:'历史超额',idle:'空闲超时',manual:'手动'}
    const materials={facts:'长期记忆',recent:'跨平台片段',handoff:'会话交接',persona:'行为设定'}
    function SessionCard({s,zone,rule,open,mutate,busy}){
      const {history,total,actual,window}=s.tokens
      return div('card stack session',
        div('split',title(s.channel==='qq'?'QQ 私聊':'飞书私聊'),div('actions',
          pill(s.managed?'桥接已接入':'仅监测',s.managed),pill(s.busy?'忙碌':'空闲',!s.busy))),
        h('strong',null,s.id),
        hint('首次记录 '+stamp(s.since,zone)+' · 已持续 '+Math.floor(s.ageMinutes/1440)+' 天 '+Math.floor(s.ageMinutes/60)%24+' 小时 '+s.ageMinutes%60+' 分钟'),
        hint('最近活动 '+stamp(s.last,zone)),
        s.reason&&hint('上次轮换 '+stamp(s.rotatedAt,zone)+' · '+reasons[s.reason]),
        div('split','历史约 '+history+' Token',rule.historyTokens?hint('轮换阈值 '+rule.historyTokens):hint('按用量轮换已关闭')),
        rule.historyTokens>0&&h('progress',{max:rule.historyTokens,value:history,'aria-label':'历史预算使用量'}),
        hint('当前上下文估计 '+total+(actual!=null?' · 上次请求输入 '+actual:'')+(window?' · 模型窗口 '+window:'')),
        div('pad',div('split','工作目录',pill(s.isolated?'已隔离':'其他目录',s.isolated)),
          hint(s.cwd||'DSH 未提供路径'),rule.isolate&&!s.isolated&&hint('新建时使用 '+s.target)),
        s.injected&&div('',h('h3',null,'最近注入 · '+stamp(s.injected.at,zone)),
          s.injected.entries.map(e=>h('div',{key:e.name,className:'hint'},materials[e.name]+' '+e.count+' 条 · 约 '+e.tokens+' Token',
            e.topics.length?' · '+e.topics.join('、'):'',
            e.times.length?' · '+e.times.map(at=>stamp(at,zone)).join('、'):''))),
        !s.managed?hint('请更新桥接适配副本，收到下一条本人私聊后刷新。'):
          s.waiting?hint('采集异常或仍有往日日报待完成，暂缓轮换。'):
          s.checkpointFailed?hint('DSH 上次保存会话失败，继续使用原会话，下次私聊再试。'):
          s.due&&hint(reasons[s.due]+'轮换已就绪，空闲时在下一条私聊前执行。'),
        div('actions',
          s.queued?button('取消轮换',()=>mutate('rotate',{id:s.id,queued:false},'已取消手动轮换'),'','',{disabled:busy||!s.managed}):
            button('安排轮换',()=>open('rotate',s),'','primary',{disabled:busy||!s.managed}),
          button('压缩上下文',()=>open('compact',s),'','',{disabled:busy||s.busy||!s.canCompact})),
        !s.canCompact&&hint('当前 DSH 未提供压缩服务。'))
    }
    function ContextConfig({config:c,mutate,busy}){
      const [form,set]=useState(c.policy)
      const update=(k,v)=>set(prev=>({...prev,[k]:v}))
      const number=(name,k,max=32000)=>field(name,h('input',{type:'number',min:0,max,required:true,
        value:form[k],onChange:e=>update(k,e.target.value===''?'':Number(e.target.value))}))
      const instructions=(label,k)=>field(label,h('textarea',{maxLength:4000,rows:3,value:form[k],
        placeholder:'可留空，仅对本平台本人私聊生效',onChange:e=>update(k,e.target.value)}))
      return h('form',{className:'card stack',onSubmit:e=>{
        e.preventDefault()
        mutate('configureContext',{version:c.version,policy:form},'上下文策略已保存')
      }},
        title('会话轮换'),
        check('跨日且日报完成后轮换',form.daily,v=>update('daily',v)),
        check('QQ 和飞书使用独立工作目录',form.isolate,v=>update('isolate',v)),
        hint('仅新建会话使用新目录。全局指令、工具和私聊共享记忆仍会生效。'),
        div('budget',number('历史 Token 阈值','historyTokens',1000000),number('空闲分钟数','idleMinutes',43200)),
        hint('任一条件满足后，在空闲时收到下一条私聊再轮换。填 0 关闭对应条件。'),
        title('记忆预算'),
        div('budget',number('长期记忆','factsTokens'),number('跨平台片段','recentTokens'),
          number('会话交接','handoffTokens'),number('单次检索','recallTokens')),
        hint('按序列化内容估算 Token。填 0 关闭该项，非零至少 256。模型请求还包含系统提示、工具等内容。'),
        h('details',null,h('summary',null,'分平台行为设定'),
          div('stack space',number('行为设定预算','personaTokens'),instructions('QQ 私聊设定','qqInstructions'),
            instructions('飞书私聊设定','feishuInstructions'),hint('内容会发送给模型，请勿填写凭据。'))),
        c.changedExternally&&hint('配置文件已在外部修改，请重启后再编辑。'),
        h('button',{type:'submit',className:'primary',disabled:busy||c.changedExternally},'保存上下文策略'))
    }
    function ContextView({rev,mutate,busy,open,data,go}){
      const {data:c,pending}=useData('context',{},rev)
      if(pending) return pending
      const today=c.trend.at(-1)
      return div('grid',div('stack',
        c.sessions.length?c.sessions.map(s=>h(SessionCard,{key:s.id,s,zone:data.zone,rule:c.policy,open,mutate,busy})):
          div('card stack',div('split',title('当前私聊'),pill('等待接入')),
            '收到本人私聊后，刷新查看当前会话、工作目录和记忆用量。',
            hint('安装对应的 QQ 或飞书桥接适配副本后，可在这里安排轮换。')),
        h(Chart,{trend:c.trend,usage:true,go}),
        hint('今日已记录 '+today.requests+' 次请求 · 输入 '+(today.input+today.cache)+'（含缓存 '+today.cache+'） · 输出 '+today.output+'。仅统计接入后 DSH 返回用量的私聊请求。')),
        h(ContextConfig,{key:c.version,config:c,mutate,busy}))
    }
    function Settings({rev,mutate,busy,open,data:d}){
      const {data,pending}=useData('settings',{},rev)
      if(pending) return pending
      return div('pair',h(Config,{key:data.config.version,config:data.config,mutate,busy}),
        div('card',div('split',title('数据库备份'),button('创建备份',()=>mutate('backup',{},'已在服务器创建数据库备份'),'archive','',{disabled:busy})),
          div('space',hint('保存在服务端 backups 目录。备份包含私聊原文，不包含插件配置。恢复前自动备份当前数据库。')),
          data.backups.length?div('clip',data.backups.map(b=>h('div',{key:b.name,className:'split line'},
            div('',new Date(b.at).toLocaleString('zh-CN',{timeZone:d.zone}),hint(Math.ceil(b.size/1024)+' KB · '+b.name.slice(-11,-3))),
            button('恢复',()=>open('restore',b),'','plain')))):empty('还没有备份')))
    }
    function Config({config:c,mutate,busy}){
      const [form,set]=useState({...c,chats:c.ownerFeishuChats.join('\n')})
      const update=patch=>set({...form,...patch})
      return h('form',{className:'card stack',onSubmit:e=>{
        e.preventDefault()
        const {chats,time,realtime,recordGroups,ownerFeishuOpenId,version}=form
        mutate('configure',{time,realtime,recordGroups,ownerFeishuOpenId:ownerFeishuOpenId.trim(),version,
          ownerFeishuChats:chats.split(/[\s,，]+/).filter(Boolean)},'配置已更新')
      }},
        title('采集与整理'),hint('当前库绑定 QQ '+c.owner+' · '+c.zone),
        c.changedExternally&&div('notice error','配置文件已在外部修改。下方显示当前服务使用的设置，请重启服务后再编辑。'),
        check('实时共享已验证的私聊片段',form.realtime,realtime=>update({realtime})),
        check('收录 QQ 群中本人与机器人的互动',form.recordGroups,recordGroups=>update({recordGroups})),
        field('每日整理时间',h('input',{type:'time',required:true,value:form.time,onChange:e=>update({time:e.target.value})})),
        field('本人飞书 Open ID',h('input',{value:form.ownerFeishuOpenId,autoComplete:'off',placeholder:'ou_…',onChange:e=>update({ownerFeishuOpenId:e.target.value})})),
        field('飞书私聊 ID',h('textarea',{rows:3,placeholder:'oc_…，每行一个',value:form.chats,onChange:e=>update({chats:e.target.value})})),
        hint('仅填写当前应用下本人单聊的 ID。清空私聊列表即可关闭飞书记忆。'),
        h('button',{type:'submit',className:'primary',disabled:busy||c.changedExternally},'保存设置'))
    }

    function Modal({modal,close,mutate,busy,error,data}){
      const ref=useRef()
      useEffect(()=>{
        const element=ref.current
        element.showModal()
        return ()=>element.close()
      },[])
      const {type,item}=modal
      const label={edit:item?'编辑记忆':'新建记忆',history:'来源与历史',delete:'删除记忆',restore:'恢复数据库',run:'立即整理',rotate:'安排轮换',compact:'压缩上下文'}[type]
      const View={edit:Edit,history:History,delete:Delete}[type]
      return h('dialog',{ref,'aria-label':label,onCancel:e=>{e.preventDefault();if(!busy)close()}},
        div('split',title(label),action('关闭','close',()=>!busy&&close())),
        error&&div('notice error space',error),
        View&&h(View,{item,zone:data.zone,mutate,busy}),
        type==='rotate'&&div('stack space','待当前任务结束且往日日报完成后，下一条本人私聊将进入新会话。旧会话记录保留。',
          hint(item.id),button('确认轮换',()=>mutate('rotate',{id:item.id,queued:true},'已安排轮换'),'','primary',{disabled:busy})),
        type==='compact'&&div('stack space','使用 DSH 原生压缩服务整理当前会话，可能调用模型并消耗额度。会话 ID 保持不变。',
          hint(item.id),button('确认压缩',()=>mutate('compact',{id:item.id}),'','primary',{disabled:busy})),
        type==='restore'&&div('stack space',h('p',null,'恢复至 '+new Date(item.at).toLocaleString('zh-CN',{timeZone:data.zone})+' 的数据。此后新增或修改的内容将被替换，当前库会先自动备份。配置保持不变。'),
          button('确认恢复',()=>mutate('restore',{name:item.name,confirm:item.name},'恢复完成，已保留恢复前的数据库快照'),'','erase',{disabled:busy})),
        type==='run'&&div('stack space','将调用 DSH 默认模型处理已到期的材料，可能消耗模型额度。当天对话仍按计划在次日整理。',
          button('确认整理',()=>mutate('run',{},'已提交整理任务，稍后刷新查看结果'),'play','primary',{disabled:busy})))
    }
    function Panel(){
      const [route,navigate]=useState({tab:'overview'})
      const [rev,reload]=useState(0)
      const [modal,show]=useState(null)
      const [busy,wait]=useState(false)
      const [notice,notify]=useState(null)
      const scroll=useRef()
      const {data,pending}=useData('overview',{},rev)
      const {tab,day}=route
      function go(tab,day){
        navigate({tab,day})
        notify(null)
        scroll.current.scrollTop=0
      }
      function open(type,item){notify(null);show({type,item})}
      function close(){show(null);notify(null)}
      async function mutate(action,params,message){
        if(busy) return
        wait(true)
        notify(null)
        try{
          const result=await api(action,params)
          if(action==='compact') message=result.tokens?'已压缩约 '+result.tokens+' Token':'本次未压缩历史内容'
          show(null)
          notify({message:result.scheduled===false?'配置已保存，整理时间待调度服务启用后同步。':message})
          reload(x=>x+1)
        }catch(e){notify({error:true,message:e.message})}
        finally{wait(false)}
      }
      const View={overview:Overview,calendar:Calendar,context:ContextView,settings:Settings}[tab]||Records
      return h('div',{className:'m4',ref:scroll},
        h('style',null,css),
        div('shell',
          div('split',div('row',div('symbol',icon('layers',23)),h('h1',null,'记忆管理'),h('small',{className:'version'},'v0.5.0')),
            div('actions',action('刷新','refresh',()=>{notify(null);reload(x=>x+1)}),
              button('新建记忆',()=>open('edit'),'plus','primary',{disabled:!data||busy}))),
          h('nav',{className:'nav','aria-label':'记忆管理'},Object.entries(tabs).map(([k,v])=>
            button(v,()=>go(k),'',tab===k?'plain active':'plain',{key:k,'aria-current':tab===k?'page':undefined}))),
          notice&&!modal&&h('div',{className:'notice'+(notice.error?' error':''),role:'status'},notice.message,action('关闭提示','close',()=>notify(null))),
          pending||h(View,{key:tab+(day||''),tab,day,rev,data,open,mutate,busy,go}),
          modal&&data&&h(Modal,{modal,close,mutate,busy,error:notice?.message,data})))
    }

    return {
      inject:['slots'],
      apply(ctx){
        ctx.slots.inject('sidebar.panellist',()=>ctx.slots.register(
          {name:'sidebar.panellist',id:ID,order:25,label:'记忆管理'},({size})=>icon('layers',size||18)))
        ctx.slots.inject('main',()=>ctx.slots.register({name:'main',key:ID},Panel))
      }
    }
  }
})
