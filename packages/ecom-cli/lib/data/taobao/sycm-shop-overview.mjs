import {setTimeout as pause} from 'node:timers/promises';
import {fail} from '../../common.mjs';
import {discover, instanceOf, readMailbox, requestInConnection, resolveContainer} from '../../browser/session.mjs';
import {businessResponse} from './sycm.mjs';

const origin = 'https://sycm.taobao.com';
const page = '生意参谋-首页-店铺概况';
const sources = {
  monthlyOverview: '/portal/month/overview.json',
  monthlyTrend: '/portal/month/trend.json',
  experienceScorecard: '/portal/new/experience/scorecard.json',
};

export function validateSycmShopOverviewOptions(options) {
  const {date} = options;
  const time = typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date) ? Date.parse(date) : NaN;
  if (!options.container?.trim() || !Number.isFinite(time) || new Date(time).toISOString().slice(0,10)!==date) {
    throw fail('INVALID_ARGUMENT','Specify --container and the homepage statistic --date in YYYY-MM-DD');
  }
}

export async function readSycmShopOverview(options, deps = {}) {
  validateSycmShopOverviewOptions(options);
  const connection = (deps.discover ?? discover)(options);
  const listed = await (deps.list ?? readMailbox)(connection);
  const container = resolveContainer(listed.containers,options.container);
  const {date} = options;
  const query = {dateType:'day',dateRange:date+'|'+date,sellerType:'online'};
  const responses = {};
  for (const [section,path] of Object.entries(sources)) {
    if (Object.keys(responses).length) await (deps.pause ?? pause)(500);
    const url = new URL(path,origin);
    if (section!=='experienceScorecard') url.search = new URLSearchParams(query).toString();
    let result;
    try {
      result = await (deps.request ?? requestInConnection)(connection,{container:container.id,url:url.href});
      const response = businessResponse(result.data);
      const {code,data} = response.content ?? {};
      if (![0,'0'].includes(code) || !data || typeof data!=='object' || Array.isArray(data)) {
        throw fail('BUSINESS_RESPONSE_INVALID','Unexpected Shengyicanmou homepage response',{executed:true});
      }
      responses[section] = {
        request:{method:'GET',url:url.href},operationId:result.operationId,httpStatus:result.httpStatus,response,
      };
    } catch (error) {
      error.operationId ??= result?.operationId;
      error.diagnostics = {...error.diagnostics,section,completedSections:Object.keys(responses)};
      throw error;
    }
  }
  return {ok:true,schemaVersion:1,page,instance:instanceOf(connection),container,
    requestedDate:date,timeZone:'Asia/Shanghai',responses};
}
