import {randomInt} from 'node:crypto';
import {setTimeout as pause} from 'node:timers/promises';
import {fail} from '../../common.mjs';
import {discover, instanceOf, readMailbox, requestInConnection, resolveContainer} from '../../browser/session.mjs';

const origin = 'https://sycm.taobao.com';
const paths = {
  accounts: '/csp/api/account/search.json',
  consultations: '/csp/api/ww/consultation/detail/list',
  messages: '/csp/api/detail/list',
};
const consultationPageSize = 10;
const timeZone = 'Asia/Shanghai';
const validDate = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;

export function chatRecordOptions(options) {
  const {'start-date': startDate, 'end-date': endDate, 'account-nick': accountNick, pages} = options;
  if (!options.container?.trim() || !validDate(startDate) || !validDate(endDate) || startDate > endDate) {
    throw fail('INVALID_ARGUMENT', 'Specify --container and an inclusive --start-date and --end-date in YYYY-MM-DD');
  }
  if (accountNick !== undefined && (typeof accountNick !== 'string' || !accountNick.trim())) {
    throw fail('INVALID_ARGUMENT', 'Specify a nonempty exact --account-nick');
  }
  if (pages !== undefined && (!/^[1-9]\d*$/.test(pages) || !Number.isSafeInteger(Number(pages)))) {
    throw fail('INVALID_ARGUMENT', '--pages must be a positive integer');
  }
  const days = (Date.parse(endDate) - Date.parse(startDate)) / 86400000 + 1;
  return {startDate, endDate, days, accountNick: accountNick?.trim(), pages: pages === undefined ? null : Number(pages)};
}

function readRows(response, key, previousTotal, readCount, pageSize) {
  const {count, [key]: rows} = response.response.data;
  const expected = previousTotal ?? count;
  if (!Number.isSafeInteger(count) || count < 0 || count !== expected || !Array.isArray(rows) ||
      rows.length > (pageSize ?? count) || readCount + rows.length > count ||
      (readCount < count && rows.length === 0) ||
      (pageSize && rows.length !== Math.min(pageSize, count - readCount))) {
    throw fail('PAGINATION_INCOMPLETE', 'The platform returned inconsistent page counts or rows', {
      operationId: response.operationId, executed: true,
    });
  }
  return {count, rows};
}

function platformId(value) {
  return (typeof value === 'number' && Number.isSafeInteger(value)) ||
    (typeof value === 'string' && value.length > 0);
}

export async function readSycmChatRecords(options, deps = {}) {
  const query = chatRecordOptions(options);
  const connection = (deps.discover ?? discover)(options);
  const listed = await (deps.list ?? readMailbox)(connection);
  const container = resolveContainer(listed.containers, options.container);
  let requestCount = 0;
  let position;
  async function read(kind, params) {
    position = {stage: kind, page: params.pageNo};
    if (requestCount) await (deps.pause ?? pause)((deps.randomInt ?? randomInt)(300, 501));
    requestCount++;
    const url = new URL(paths[kind], origin);
    url.search = new URLSearchParams(params).toString();
    const transport = await (deps.request ?? requestInConnection)(connection, {container: container.id, url: url.href});
    const {data: response, operationId, httpStatus} = transport;
    if (response?.success !== true || ![200, '200'].includes(response.code) ||
        !response.data || typeof response.data !== 'object' || Array.isArray(response.data)) {
      throw fail('BUSINESS_RESPONSE_INVALID', 'Shengyicanmou did not return a successful chat report response', {
        operationId, executed: true, diagnostics: {
          platformCode: /^\d{1,10}$/.test(response?.code) ? response.code : undefined,
        },
      });
    }
    return {page: params.pageNo, operationId, httpStatus, response};
  }

  let accountId;
  if (query.accountNick !== undefined) {
    const matches = new Map();
    let total;
    let readCount = 0;
    for (let pageNo = 1; total === undefined || readCount < total; pageNo++) {
      const result = await read('accounts', {pageNo, pageSize: 100});
      const {count, rows} = readRows(result, 'result', total, readCount, 100);
      total = count;
      readCount += rows.length;
      for (const row of rows) {
        if (row.accountNick !== query.accountNick) continue;
        if (!platformId(row.accountId)) throw fail('BUSINESS_RESPONSE_INVALID', 'The matching customer service account has an invalid ID', {executed: true});
        matches.set(String(row.accountId), row.accountId);
      }
    }
    if (matches.size !== 1) {
      throw fail(matches.size ? 'ACCOUNT_AMBIGUOUS' : 'ACCOUNT_NOT_FOUND',
        'Specify one exact customer service Wangwang name listed by Shengyicanmou', {executed: true});
    }
    [accountId] = matches.values();
  }

  const result = {
    ok: true, status: 'complete', schemaVersion: 1,
    page: '生意参谋-服务-绩效明细-接待明细-旺旺咨询明细',
    instance: instanceOf(connection), container,
    period: {startDate: query.startDate, endDate: query.endDate, timeZone},
    account: query.accountNick === undefined ? null : {accountNick: query.accountNick},
    requestedPages: query.pages,
    totalConsultations: null, consultationCount: 0, totalPages: null, completedChats: 0, requestCount: 0,
    listPages: [], chats: [],
  };
  const listQuery = {
    pageSize: consultationPageSize, orderBy: 'dateId', order: 'desc',
    startDate: query.startDate.replaceAll('-', ''), endDate: query.endDate.replaceAll('-', ''),
    dateType: 'day', dateRange: `${query.days}d`,
    ...(accountId === undefined ? {} : {accountId}),
  };
  try {
    for (let pageNo = 1; pageNo === 1 || pageNo <= Math.min(result.totalPages, query.pages ?? Infinity); pageNo++) {
      const page = await read('consultations', {...listQuery, pageNo});
      const {count, rows} = readRows(page, 'dataSource', result.totalConsultations, result.consultationCount, consultationPageSize);
      if (rows.some(row => !/^\d{8}$/.test(row?.dateId) || String(row.dateId) < listQuery.startDate ||
          String(row.dateId) > listQuery.endDate ||
          (accountId !== undefined && String(row.accountId) !== String(accountId)))) {
        throw fail('BUSINESS_RESPONSE_INVALID', 'A consultation falls outside the requested dates or customer service account', {
          operationId: page.operationId, executed: true,
        });
      }
      result.totalConsultations = count;
      result.totalPages = Math.ceil(count / consultationPageSize);
      result.listPages.push(page);
      result.consultationCount += rows.length;
    }
    for (const listPage of result.listPages) {
      const rows = listPage.response.data.dataSource;
      for (const [rowIndex, row] of rows.entries()) {
        const chat = {listPage: listPage.page, rowIndex, status: 'partial', messageCount: 0, pages: []};
        result.chats.push(chat);
        position = {stage: 'messages', page: 1};
        const keys = [row?.dateId, row?.sellerId, row?.accountId, row?.buyerId];
        if (!keys.every(platformId)) throw fail('BUSINESS_RESPONSE_INVALID', 'A consultation is missing a valid message lookup key', {executed: true});
        const dataId = keys.join('_');
        let total;
        for (let pageNo = 1; total === undefined || chat.messageCount < total; pageNo++) {
          const page = await read('messages', {dataId, dateType: 1, startDate: 1, endDate: 1, dateRange: 1, pageNo});
          const {count, rows: messages} = readRows(page, 'dataSource', total, chat.messageCount);
          total = count;
          chat.pages.push(page);
          chat.messageCount += messages.length;
        }
        chat.status = 'complete';
        result.completedChats++;
      }
    }
  } catch (error) {
    if (!result.listPages.length || !error.code) throw error;
    const chat = result.chats.at(-1);
    result.status = 'partial';
    result.error = {
      code: error.code, message: error.message, executed: error.executed,
      operationId: error.operationId, httpStatus: error.httpStatus, ...position,
      ...(position.stage === 'messages' && chat?.status === 'partial' ? {listPage: chat.listPage, rowIndex: chat.rowIndex} : {}),
    };
  }
  result.requestCount = requestCount;
  return result;
}
