import {fail} from '../../common.mjs';

export const dmpPage = 'https://dmp.taobao.com/index_new.html#!/items/growup-path';
const web = 'https://dmp.taobao.com';
const gateway = 'https://dmp.advgateway.taobao.com';
const dates = ['startDate', 'endDate'];
const comparison = ['itemId', 'succItemIds', ...dates];
const pairedDates = [...comparison, 'succStartDate', 'succEndDate'];

export const dmpReads = [
  ['dmp.growth-owned-items', 'GET', gateway, '/api/goods/analysis/item/list', ['page', 'pageSize']],
  ['dmp.growth-success-items', 'GET', gateway, '/api/goods/grow/define/success/item/list',
    ['itemId', 'keyword', 'page', 'pageSize', 'thedate']],
  ['dmp.growth-trend', 'GET', gateway, '/api/goods/grow/define/line/data',
    ['itemId', 'successItemId', ...dates]],
  ['dmp.growth-indicators', 'POST', web, '/api_2/goods/grow/comparison/key/indicators', pairedDates],
  ['dmp.growth-scenes', 'GET', gateway, '/api/goods/grow/comparison/scene', comparison],
  ['dmp.growth-keywords', 'GET', gateway, '/api/goods/grow/comparison/scene/keyword', comparison],
  ['dmp.growth-crowd', 'POST', web, '/api_2/goods/grow/comparison/key/crowd', pairedDates],
  ['dmp.audience-dimension', 'POST', gateway, '/api/dmp/insight/tag/chart', ['itemId']],
].map(([id, method, origin, path, requiredParams]) => ({
  id, method, origin, path, requiredParams, service: 'dmp', entryUrl: dmpPage, sideEffect: 'none',
  ...(method === 'POST' ? {encoding: 'json'} : {}),
}));

export const audienceDays = [7, 15, 30, 90];
export const audienceBehaviors = {
  purchase: ['4', '购买'], browse: ['1', '浏览'], favorite: ['2', '收藏'],
  cart: ['3', '加购'], search: ['5', '搜索'],
};
export const audienceDimensions = {
  gender: 114554, age: 114555, consumption: 163535, city: 213510, segments: 266238,
};
export const isDmpItemId = value => typeof value === 'string' && /^[1-9]\d{0,29}$/.test(value);

export function audienceOptions(params) {
  const {itemId, days = 30, audienceType = 'purchase', dimension} = params;
  if (Object.keys(params).some(key => !['itemId', 'days', 'audienceType', 'dimension'].includes(key)) ||
      !isDmpItemId(itemId) || !audienceDays.includes(days) ||
      !Object.hasOwn(audienceBehaviors, audienceType) ||
      (dimension !== undefined && !Object.hasOwn(audienceDimensions, dimension))) {
    throw fail('INVALID_ARGUMENT', 'Specify a numeric itemId, days 7/15/30/90, a supported audience type and an optional dimension');
  }
  return {itemId, days, audienceType, dimension};
}

export function audienceRequest({itemId, days, audienceType, dimension}) {
  const [code, label] = audienceBehaviors[audienceType];
  const select = (optionGroupId, values, names) =>
    ({tagId: '283736', optionGroupId, tagName: '同行宝贝行为人群', values, names});
  return {
    appCode: 'dmpInsight', needUnknown: true, tagId: audienceDimensions[dimension],
    selectTagOptionSetDTO: {operator: 1, selectTagOptionSetDTO: [{operator: 1, selects: [
      select(303279, itemId, itemId), select(303280, code, label),
      select(303281, String(days), '最近' + days + '天'),
    ]}]},
  };
}

export const dmpTerminalError = error =>
  ['RISK_VERIFICATION_REQUIRED', 'AUTH_OR_RISK_CHALLENGE', 'AUTH_REQUIRED',
    'AUTH_CONTEXT_REQUIRED', 'RATE_LIMITED', 'CONTAINER_PLATFORM_MISMATCH',
    'BROWSER_UPGRADE_REQUIRED', 'INSTANCE_CHANGED', 'PROTOCOL_MISMATCH', 'BUSINESS_ROUTE_UNSUPPORTED',
    'UNKNOWN_OPERATION', 'ROUTE_MISMATCH'].includes(error.code) || [401, 403, 429].includes(error.httpStatus);

export function dmpFailure(error) {
  const {code, message, operationId, httpStatus, executed, platformResponse} = error;
  return {
    code: code ?? 'DMP_READ_FAILED', message, operationId, httpStatus, executed,
    ...(platformResponse === undefined || dmpTerminalError(error) ? {} : {platformResponse}),
  };
}
