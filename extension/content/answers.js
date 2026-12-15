function createAnswers(){
 let attempted,automatic=false,task,key="",result;
 function signature(q){
   return JSON.stringify([q.questionNumber,q.questionType,q.context,q.stem,q.options,q.images,q.warnings]);
 }
 function cancel(){
   
   
   const old=task;task=null;
   old?.disconnect();
 }
 const errors={DS_KEY:"请在插件弹窗的 AI 助手中设置或更新 DeepSeek 密钥",DS_BALANCE:"DeepSeek 余额不足",
    DS_LIMIT:"DeepSeek 请求过于频繁，请稍后再试",DS_API:"DeepSeek 服务异常",DS_INPUT:"DeepSeek 拒绝请求，请检查搜索工具支持及图片格式",
    DS_DENIED:"DeepSeek 拒绝访问",PROVIDER_CHANGED:"服务已切换，请重新点击",LIMIT:"计划额度或请求频率受限，请检查用量",AUTH:"请重新授权 ChatGPT",FORBIDDEN:"账号或工作区不允许此请求",
    OFFLINE:"请启动本地服务并检查连接",MISSING_IMAGE:"图片不完整，请重新识别",SIZE:"题目图片过大",BUSY:"服务忙，请稍后重试",
    SEARCH:"当前模型或账号不支持联网搜索",INCOMPLETE:"生成未完成，请重试",MODEL:"无可用图文模型",NETWORK:"网络异常，请重试"};
 function start(panel,q,provider){
   cancel();
   if(!q||q.warnings?.some(w=>/不完整|为空|尚未就绪|无法在本地|查看原题/.test(w))){
     panel.showAnswer("识别不完整，请重新识别");return;
   }
   panel.showAnswer(provider==="deepseek"?"正在发送至 DeepSeek":"正在发送至 OpenAI",true);
   try{
     result=null;
     const port=task=chrome.runtime.connect({name:"answer"});
     let text="";
     port.onMessage.addListener(m=>{
       if (port!==task)return;
       if (m.error){cancel();panel.showAnswer(errors[m.error]||"请求失败 "+m.error);}
       else if(m.answer){
         result={provider,key:signature(q),message:m};
         const reported=typeof m.reportedModel==="string" && m.reportedModel.trim()
           ? m.reportedModel.trim().slice(0,120) : "未确认";
         cancel();panel.showAnswer(m.answer,false,m.links,(provider!=="deepseek"?"已完成":m.searched!==true?"未确认联网":m.links?.length?"已联网搜索":"已搜索，未附引用")+" · 返回模型："+reported);
       }else if(m.delta){text+=m.delta;panel.showAnswer(text,true,[],"生成中");}
       else if(m.status)panel.showAnswer(m.status,true);
     });
     port.onDisconnect.addListener(()=>{
       void chrome.runtime.lastError;
       if (task===port){task=null;panel.showAnswer("连接中断，请重试");}
     });
     port.postMessage({provider,question:q});
   }catch{cancel();panel.showAnswer("连接失败，请刷新页面");}
 }
 return {
   reset(){cancel();key="";result=null;},
   solve(panel,provider,enabled){
     if(!enabled){
       if(automatic&&task){cancel();panel.showAnswer("已取消");attempted=null;}
       automatic=false;
       return;
     }
     if(!key||task||result||attempted===key)return;
     attempted=key;
     automatic=true;
     start(panel,questionState.current(),provider);
   },
   last(){return result;},
   busy(){return !!task;},
   click(panel,provider="gpt"){
     automatic=false;
     attempted=key;
     if (task){cancel();panel.showAnswer("已取消");return;}
     const q=questionState.current();

     start(panel,q,provider);
   },
   update(panel,q){
     const next=signature(q);
     if (next!==key){
       cancel();key=next;result=null;
       panel.display(q);panel.showAnswer("等待请求");
     }


   }
 };
}
