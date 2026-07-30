require('array.prototype.findindex').shim();
const TelegramBot = require('node-telegram-bot-api');
const axios = require('axios');
const fs = require('fs');
const path = require('path');
const PDFDocument = require('pdfkit');
require('dotenv').config();

const TELEGRAM_BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN;

const USDT_BEP20_CONTRACT = '0x55d398326f99059ff775485246999027b3197955';
const USDT_TRC20_CONTRACT = 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t';

const POLL_INTERVAL = parseInt(process.env.POLL_INTERVAL || '15000');
const DATA_FILE = path.join(__dirname, 'data.json');

const USDT_DECIMALS_BEP20 = 18;
const USDT_DECIMALS_TRC20 = 6;

const BSC_RPC_LIST = [
  'https://bsc-dataseed.binance.org/',
  'https://bsc-dataseed1.binance.org/',
  'https://bsc-dataseed1.defibit.io/',
  'https://bsc-dataseed1.ninicoin.io/',
  'https://bsc-dataseed2.defibit.io/',
  'https://bsc-dataseed3.defibit.io/',
  'https://bsc-dataseed4.defibit.io/',
  'https://bsc-dataseed2.ninicoin.io/',
  'https://bsc-dataseed3.ninicoin.io/',
  'https://bsc-dataseed4.ninicoin.io/',
];

const TRANSFER_TOPIC = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';

function toHex(n) {
  let h = Number(n).toString(16);
  if (h.length % 2) h = '0' + h;
  return '0x' + h;
}

function hexToNumber(hex) {
  if (typeof hex === 'number') return hex;
  if (hex.startsWith('0x') || hex.startsWith('0X')) hex = hex.slice(2);
  return parseInt(hex, 16);
}

function hexToBigIntStr(hex) {
  if (hex.startsWith('0x') || hex.startsWith('0X')) hex = hex.slice(2);
  hex = hex.replace(/^0+/, '') || '0';
  if (hex === '0') return '0';
  let result = 0n;
  for (let i = 0; i < hex.length; i++) {
    result = result * 16n + BigInt(parseInt(hex[i], 16));
  }
  return result.toString();
}

function padAddressTo64(addr) {
  let a = addr.toLowerCase();
  if (a.startsWith('0x')) a = a.slice(2);
  while (a.length < 64) a = '0' + a;
  return '0x' + a;
}

function topicToAddress(topic) {
  let t = topic;
  if (t.startsWith('0x')) t = t.slice(2);
  return '0x' + t.slice(-40);
}

function randomBscRpc() {
  return BSC_RPC_LIST[Math.floor(Math.random() * BSC_RPC_LIST.length)];
}

async function bscRpcPost(rpc, payload, timeoutMs) {
  const res = await axios.post(rpc, payload, {
    timeout: timeoutMs || 30000,
    headers: { 'Content-Type': 'application/json' }
  });
  return res.data;
}

const BALANCE_OF_SELECTOR = '0x70a08231';

function encodeBalanceOfCall(address) {
  let a = address.toLowerCase();
  if (a.startsWith('0x')) a = a.slice(2);
  while (a.length < 64) a = '0' + a;
  return BALANCE_OF_SELECTOR + a;
}

async function getBep20UsdtBalance(address) {
  const data = encodeBalanceOfCall(address);
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const rpc = randomBscRpc();
      const raw = await bscRpcPost(rpc, {
        jsonrpc: '2.0',
        method: 'eth_call',
        params: [{ to: USDT_BEP20_CONTRACT, data }, 'latest'],
        id: 1
      });
      if (raw && raw.result) {
        const balStr = hexToBigIntStr(raw.result);
        const balNum = Number(balStr) / Math.pow(10, USDT_DECIMALS_BEP20);
        return { success: true, balance: balNum, rawWei: balStr };
      }
      throw new Error('Invalid eth_call response');
    } catch (e) {
      if (attempt === 2) return { success: false, balance: 0, error: e.message, rawWei: '0' };
      await new Promise(r => setTimeout(r, 700));
    }
  }
  return { success: false, balance: 0, error: 'All RPC attempts failed', rawWei: '0' };
}

async function getTrc20UsdtBalance(address) {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const url = `https://api.trongrid.io/v1/accounts/${address}`;
      const res = await axios.get(url, { timeout: 30000 });
      if (res.data && res.data.success && Array.isArray(res.data.data) && res.data.data.length > 0) {
        const trc20Balances = res.data.data[0].trc20 || [];
        const match = trc20Balances.find(item => typeof item === 'object' && item[USDT_TRC20_CONTRACT] !== undefined);
        if (match) {
          const raw = String(match[USDT_TRC20_CONTRACT] || '0');
          const balNum = Number(raw) / Math.pow(10, USDT_DECIMALS_TRC20);
          return { success: true, balance: balNum, rawSun: raw };
        }
        return { success: true, balance: 0, rawSun: '0' };
      }
      throw new Error(res.data ? (res.data.error || 'TronGrid response error') : 'Empty response');
    } catch (e) {
      if (attempt === 2) return { success: false, balance: 0, error: e.message, rawSun: '0' };
      await new Promise(r => setTimeout(r, 1000));
    }
  }
  return { success: false, balance: 0, error: 'All TronGrid attempts failed', rawSun: '0' };
}

function formatUsdt(num) {
  if (typeof num !== 'number') num = Number(num) || 0;
  return num.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 6 });
}

function sortHighToLow(list) {
  return list.slice().sort((a, b) => (b.balance || 0) - (a.balance || 0));
}

function createSimplePdf(title, subtitle, accentColor, rows, filePath) {
  return new Promise((resolve, reject) => {
    try {
      const doc = new PDFDocument({ size: 'A4', margin: 40, info: { Title: title, Creator: 'BEP TRC Monitor Bot' } });
      const stream = fs.createWriteStream(filePath);
      stream.on('finish', () => resolve(filePath));
      stream.on('error', reject);
      doc.pipe(stream);

      const sorted = sortHighToLow(rows);
      const total = sorted.reduce((s, r) => s + (r.balance || 0), 0);
      const nonZero = sorted.filter(r => (r.balance || 0) > 0).length;

      doc
        .fontSize(22).fillColor(accentColor).text(title, { align: 'center', underline: true })
        .moveDown(0.2)
        .fontSize(11).fillColor('#4b5563').text(subtitle, { align: 'center' })
        .moveDown(0.4)
        .fontSize(12).fillColor('#111827')
        .text(`Total Addresses: ${sorted.length}   ·   Non-Zero: ${nonZero}   ·   TOTAL: ${formatUsdt(total)} USDT`, { align: 'center' })
        .moveDown(1);

      if (sorted.length === 0) {
        doc.fontSize(12).fillColor('#6b7280').text('No addresses found.', { align: 'center' });
        doc.end();
        return;
      }

      const pageWidth = doc.page.width - doc.page.margins.left - doc.page.margins.right;
      const colRank = 38;
      const colBal = 110;
      const colAddr = pageWidth - colRank - colBal - 24;

      doc
        .fontSize(10).fillColor('#111827')
        .rect(doc.x, doc.y, pageWidth, 16).fillAndStroke('#e5e7eb', '#d1d5db')
        .fillColor('#111827')
        .text('#', doc.x + 6, doc.y + 4, { width: colRank - 12, align: 'left' })
        .text('Balance (USDT)', doc.x + colRank, doc.y + 4, { width: colBal, align: 'right' })
        .text('Address', doc.x + colRank + colBal + 12, doc.y + 4, { width: colAddr, align: 'left' });

      doc.moveDown(0.7);

      sorted.forEach((row, idx) => {
        const bal = row.balance || 0;
        const balText = formatUsdt(bal);
        const zebra = idx % 2 === 0 ? '#f9fafb' : '#ffffff';
        const yTop = doc.y - 2;
        doc.rect(doc.x, yTop, pageWidth, 13).fillAndStroke(zebra, zebra);
        const balColor = bal > 10000 ? '#15803d' : bal > 1000 ? '#0369a1' : bal > 100 ? '#b45309' : bal > 0 ? '#111827' : '#9ca3af';
        doc
          .fontSize(10).fillColor('#374151')
          .text(String(idx + 1), doc.x + 6, yTop + 3, { width: colRank - 12, align: 'left' })
          .fillColor(balColor)
          .text(balText, doc.x + colRank, yTop + 3, { width: colBal, align: 'right' })
          .fillColor('#111827')
          .text(row.address, doc.x + colRank + colBal + 12, yTop + 3, { width: colAddr, align: 'left' });

        if (row.error) {
          doc.fillColor('#dc2626').fontSize(8).text('   [Error: ' + row.error + ']');
        }
        doc.moveDown(0.15);
      });

      doc.moveDown(0.8);
      doc
        .fontSize(13).fillColor(accentColor)
        .text(`TOTAL BALANCE: ${formatUsdt(total)} USDT`, { align: 'right', underline: true })
        .moveDown(0.3)
        .fontSize(10).fillColor('#4b5563')
        .text(`${sorted.length} addresses  ·  ${nonZero} non-zero  ·  Generated: ${new Date().toLocaleString()}`, { align: 'right' });

      doc.end();
    } catch (e) {
      reject(e);
    }
  });
}

function createBep20Pdf(rows, filePath) {
  return createSimplePdf(
    'BEP20 (BSC) USDT Balances',
    `Contract: ${USDT_BEP20_CONTRACT}  ·  Sorted Highest → Lowest`,
    '#0891b2',
    rows,
    filePath
  );
}

function createTrc20Pdf(rows, filePath) {
  return createSimplePdf(
    'TRC20 (TRON) USDT Balances',
    `Contract: ${USDT_TRC20_CONTRACT}  ·  Sorted Highest → Lowest`,
    '#7c3aed',
    rows,
    filePath
  );
}

let bot;
let data = {
  addresses: {},
  lastChecked: {}
};

function loadData() {
  if (fs.existsSync(DATA_FILE)) {
    try {
      const raw = fs.readFileSync(DATA_FILE, 'utf8');
      data = JSON.parse(raw);
      if (!data.addresses) data.addresses = {};
      if (!data.lastChecked) data.lastChecked = {};
    } catch (e) {
      console.error('Data file corrupted, starting fresh:', e.message);
      data = { addresses: {}, lastChecked: {} };
    }
  }
}

function saveData() {
  fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2));
}

function isValidBep20Address(addr) {
  return /^0x[a-fA-F0-9]{40}$/.test(addr);
}

function isValidTrc20Address(addr) {
  return /^T[a-zA-Z0-9]{33}$/.test(addr);
}

function detectAddressType(addr) {
  if (isValidBep20Address(addr)) return 'BEP20';
  if (isValidTrc20Address(addr)) return 'TRC20';
  return null;
}

function formatAmount(raw, decimals) {
  try {
    const num = parseFloat(raw) / Math.pow(10, decimals);
    return num.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 6 });
  } catch {
    return raw;
  }
}

function shortenAddress(addr) {
  if (addr.length <= 12) return addr;
  return addr.slice(0, 8) + '...' + addr.slice(-6);
}

function extractAddresses(text) {
  const cleaned = text.replace(/^\/(add|bulk|removebulk)\b[^\n\r]*/i, '').trim();
  const tokens = cleaned
    .split(/[\s,;\n\r\t|]+/)
    .map(t => t.trim())
    .filter(t => t.length > 0);
  return tokens;
}

async function addAddressesForChat(chatId, rawAddresses) {
  if (!data.addresses[chatId]) data.addresses[chatId] = [];

  const added = [];
  const duplicates = [];
  const invalid = [];
  const bep20Init = [];
  const trc20Init = [];

  for (const rawAddress of rawAddresses) {
    const type = detectAddressType(rawAddress);
    if (!type) {
      invalid.push(rawAddress);
      continue;
    }

    if (data.addresses[chatId].includes(rawAddress)) {
      duplicates.push({ address: rawAddress, type });
      continue;
    }

    data.addresses[chatId].push(rawAddress);

    if (!data.lastChecked[rawAddress]) {
      data.lastChecked[rawAddress] = {};
      if (type === 'BEP20') bep20Init.push(rawAddress);
      else trc20Init.push(rawAddress);
    }

    added.push({ address: rawAddress, type });
  }

  for (const addr of bep20Init) {
    try { await fetchBep20Transactions(addr); } catch (e) {}
  }
  for (const addr of trc20Init) {
    try { await fetchTrc20Transactions(addr); } catch (e) {}
  }

  saveData();

  return { added, duplicates, invalid };
}

function formatBulkResult({ added, duplicates, invalid, action = 'Added' }) {
  const parts = [];
  const icon = action === 'Removed' ? '🗑️' : '✅';
  const actionLbl = action === 'Removed' ? 'Removal' : 'Import';

  if (added.length > 0) {
    const bepCount = added.filter(a => a.type === 'BEP20').length;
    const trcCount = added.filter(a => a.type === 'TRC20').length;
    let header = `*${action} ${added.length} address(es)*`;
    if (bepCount || trcCount) header += `  (BEP20: ${bepCount}, TRC20: ${trcCount})`;
    parts.push(`${icon} ${header}\n`);
    added.slice(0, 20).forEach((a, i) => {
      parts.push(`${i + 1}. \`${a.address}\` — *${a.type}*`);
    });
    if (added.length > 20) {
      parts.push(`...and ${added.length - 20} more`);
    }
  }

  if (duplicates.length > 0) {
    if (parts.length) parts.push('');
    parts.push(`⚠️ *Already in list (${duplicates.length}):*`);
    duplicates.slice(0, 10).forEach(d => {
      parts.push(`  • \`${d.address}\``);
    });
    if (duplicates.length > 10) parts.push(`  ...and ${duplicates.length - 10} more`);
  }

  if (invalid.length > 0) {
    if (parts.length) parts.push('');
    parts.push(`❌ *Invalid (${invalid.length}):*`);
    invalid.slice(0, 10).forEach(addr => {
      parts.push(`  • \`${addr}\``);
    });
    if (invalid.length > 10) parts.push(`  ...and ${invalid.length - 10} more`);
  }

  if (parts.length === 0) {
    parts.push(`ℹ️ No valid addresses provided.`);
  }

  parts.unshift(`📦 *Bulk ${actionLbl} Result*\n`);
  return parts.join('\n');
}

async function removeAddressesForChat(chatId, rawAddresses) {
  if (!data.addresses[chatId]) data.addresses[chatId] = [];

  const removed = [];
  const notFound = [];
  const invalid = [];

  for (const rawAddress of rawAddresses) {
    const type = detectAddressType(rawAddress);
    if (!type) {
      invalid.push(rawAddress);
      continue;
    }

    if (!data.addresses[chatId].includes(rawAddress)) {
      notFound.push({ address: rawAddress, type });
      continue;
    }

    data.addresses[chatId] = data.addresses[chatId].filter(a => a !== rawAddress);
    removed.push({ address: rawAddress, type });
  }

  for (const item of removed) {
    const stillInUse = Object.values(data.addresses).some(list => list.includes(item.address));
    if (!stillInUse) delete data.lastChecked[item.address];
  }

  saveData();
  return { removed, notFound, invalid };
}

async function fetchBep20Transactions(address) {
  const addrLower = address.toLowerCase();
  const paddedTo = padAddressTo64(addrLower);
  const paddedFrom = padAddressTo64(addrLower);
  const lastBlock = parseInt(data.lastChecked[address]?.bscBlock || '0');
  const BLOCK_CHUNK = 2000;

  let rpc;
  let fromBlock;
  let latestBlock;

  for (let attempt = 0; attempt < BSC_RPC_LIST.length; attempt++) {
    try {
      rpc = randomBscRpc();
      const raw = await bscRpcPost(rpc, {
        jsonrpc: '2.0',
        method: 'eth_blockNumber',
        params: [],
        id: 1
      });
      if (!raw || !raw.result) throw new Error('Invalid eth_blockNumber response');
      latestBlock = hexToNumber(raw.result);
      fromBlock = lastBlock > 0 ? lastBlock : Math.max(0, latestBlock - 100);
      if (fromBlock > latestBlock) return [];
      break;
    } catch (e) {
      console.error(`BSC RPC connect attempt ${attempt + 1} failed:`, e.message);
      if (attempt === BSC_RPC_LIST.length - 1) return [];
      await new Promise(r => setTimeout(r, 1000));
    }
  }

  const allLogs = [];
  let currentFrom = fromBlock;

  while (currentFrom <= latestBlock) {
    const currentTo = Math.min(currentFrom + BLOCK_CHUNK - 1, latestBlock);
    let logsIncoming = [];
    let logsOutgoing = [];

    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        rpc = randomBscRpc();
        const batch = [
          { jsonrpc: '2.0', id: 1, method: 'eth_getLogs', params: [{
              address: USDT_BEP20_CONTRACT,
              fromBlock: toHex(currentFrom),
              toBlock: toHex(currentTo),
              topics: [TRANSFER_TOPIC, null, paddedTo]
            }] },
          { jsonrpc: '2.0', id: 2, method: 'eth_getLogs', params: [{
              address: USDT_BEP20_CONTRACT,
              fromBlock: toHex(currentFrom),
              toBlock: toHex(currentTo),
              topics: [TRANSFER_TOPIC, paddedFrom, null]
            }] }
        ];
        const results = await bscRpcPost(rpc, batch);
        if (Array.isArray(results)) {
          const r1 = results.find(r => r.id === 1);
          const r2 = results.find(r => r.id === 2);
          if (r1 && Array.isArray(r1.result)) logsIncoming = r1.result;
          if (r2 && Array.isArray(r2.result)) logsOutgoing = r2.result;
        }
        break;
      } catch (e) {
        console.error(`BSC getLogs chunk attempt ${attempt + 1} error:`, e.message);
        if (attempt === 2) {
          logsIncoming = [];
          logsOutgoing = [];
        } else {
          await new Promise(r => setTimeout(r, 1500));
        }
      }
    }

    allLogs.push(...logsIncoming, ...logsOutgoing);
    currentFrom = currentTo + 1;
  }

  const uniqueLogs = [];
  const seen = new Set();
  for (const log of allLogs) {
    const key = log.transactionHash + '_' + log.logIndex;
    if (!seen.has(key)) {
      seen.add(key);
      uniqueLogs.push(log);
    }
  }

  uniqueLogs.sort((a, b) => {
    const ba = hexToNumber(a.blockNumber);
    const bb = hexToNumber(b.blockNumber);
    if (ba !== bb) return ba - bb;
    return hexToNumber(a.logIndex) - hexToNumber(b.logIndex);
  });

  const blockTimeCache = {};
  const txs = [];

  for (const log of uniqueLogs) {
    try {
      const blockNum = hexToNumber(log.blockNumber);
      let timestamp;
      if (blockTimeCache[blockNum]) {
        timestamp = blockTimeCache[blockNum];
      } else {
        let got = false;
        for (let attempt = 0; attempt < 2 && !got; attempt++) {
          try {
            rpc = randomBscRpc();
            const raw = await bscRpcPost(rpc, {
              jsonrpc: '2.0', method: 'eth_getBlockByNumber',
              params: [toHex(blockNum), false], id: 1
            });
            if (raw && raw.result) {
              timestamp = hexToNumber(raw.result.timestamp);
              blockTimeCache[blockNum] = timestamp;
              got = true;
            }
          } catch {}
        }
        if (!got) timestamp = Math.floor(Date.now() / 1000);
      }

      const from = topicToAddress(log.topics[1]);
      const to = topicToAddress(log.topics[2]);
      const value = hexToBigIntStr(log.data);

      txs.push({
        value,
        from,
        to,
        hash: log.transactionHash,
        blockNumber: blockNum.toString(),
        timeStamp: timestamp.toString(),
        contractAddress: USDT_BEP20_CONTRACT
      });
    } catch (e) {
      console.error('Decode log error:', e.message);
    }
  }

  if (latestBlock > lastBlock) {
    if (!data.lastChecked[address]) data.lastChecked[address] = {};
    data.lastChecked[address].bscBlock = (latestBlock + 1).toString();
  }

  return txs;
}

async function fetchTrc20Transactions(address) {
  const lastTs = data.lastChecked[address]?.tronTs || 0;
  const minTs = lastTs > 0 ? lastTs * 1000 : (Date.now() - 3600000);
  
  const url = `https://api.trongrid.io/v1/accounts/${address}/transactions/trc20?contract_address=${USDT_TRC20_CONTRACT}&limit=200&min_timestamp=${minTs}&order_by=block_timestamp,asc`;
  
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await axios.get(url, { timeout: 30000 });
      if (res.data && res.data.success && Array.isArray(res.data.data)) {
        const txs = res.data.data.filter(tx => 
          tx.contract_address === USDT_TRC20_CONTRACT
        );
        if (txs.length > 0) {
          const maxTs = Math.max(...txs.map(tx => Math.floor((tx.block_timestamp || 0) / 1000)));
          if (!data.lastChecked[address]) data.lastChecked[address] = {};
          data.lastChecked[address].tronTs = maxTs + 1;
        }
        return txs;
      }
      return [];
    } catch (e) {
      console.error(`TronGrid attempt ${attempt + 1} error for ${address}:`, e.message);
      if (attempt === 2) return [];
      await new Promise(r => setTimeout(r, 1500));
    }
  }
  return [];
}

function buildBep20Notification(tx, monitoredAddress) {
  const amount = formatAmount(tx.value, USDT_DECIMALS_BEP20);
  const isIncoming = tx.to.toLowerCase() === monitoredAddress.toLowerCase();
  const direction = isIncoming ? '📥 DEPOSIT' : '📤 TRANSFER OUT';
  const counterparty = isIncoming ? tx.from : tx.to;
  
  return (
    `🔔 *USDT BEP20 Activity*\n\n` +
    `${direction}\n\n` +
    `💰 *Amount:* ${amount} USDT\n` +
    `👤 *Monitored:* \`${shortenAddress(monitoredAddress)}\`\n` +
    `${isIncoming ? '🟢 From' : '🔴 To'}: \`${shortenAddress(counterparty)}\`\n\n` +
    `🔗 *Tx Hash:* \`${tx.hash}\`\n` +
    `📦 *Block:* ${tx.blockNumber}\n` +
    `🕐 *Time:* ${new Date(parseInt(tx.timeStamp) * 1000).toLocaleString()}\n\n` +
    `[View on BscScan](https://bscscan.com/tx/${tx.hash})`
  );
}

function buildTrc20Notification(tx, monitoredAddress) {
  const amount = formatAmount(tx.value, USDT_DECIMALS_TRC20);
  const isIncoming = tx.to.toLowerCase() === monitoredAddress.toLowerCase();
  const direction = isIncoming ? '📥 DEPOSIT' : '📤 TRANSFER OUT';
  const counterparty = isIncoming ? tx.from : tx.to;
  
  return (
    `🔔 *USDT TRC20 Activity*\n\n` +
    `${direction}\n\n` +
    `💰 *Amount:* ${amount} USDT\n` +
    `👤 *Monitored:* \`${shortenAddress(monitoredAddress)}\`\n` +
    `${isIncoming ? '🟢 From' : '🔴 To'}: \`${shortenAddress(counterparty)}\`\n\n` +
    `🔗 *Tx Hash:* \`${tx.transaction_id}\`\n` +
    `🕐 *Time:* ${new Date(tx.block_timestamp).toLocaleString()}\n\n` +
    `[View on TronScan](https://tronscan.org/#/transaction/${tx.transaction_id})`
  );
}

function getChatIdsForAddress(address) {
  const chats = [];
  for (const chatId in data.addresses) {
    if (data.addresses[chatId].includes(address)) {
      chats.push(chatId);
    }
  }
  return chats;
}

async function checkAllAddresses() {
  const allAddresses = new Set();
  for (const chatId in data.addresses) {
    data.addresses[chatId].forEach(addr => allAddresses.add(addr));
  }

  for (const address of allAddresses) {
    const type = detectAddressType(address);
    if (!type) continue;

    let txs = [];
    if (type === 'BEP20') {
      txs = await fetchBep20Transactions(address);
    } else if (type === 'TRC20') {
      txs = await fetchTrc20Transactions(address);
    }

    const chatIds = getChatIdsForAddress(address);

    for (const tx of txs) {
      let msg;
      if (type === 'BEP20') {
        msg = buildBep20Notification(tx, address);
      } else {
        msg = buildTrc20Notification(tx, address);
      }
      
      for (const chatId of chatIds) {
        try {
          await bot.sendMessage(chatId, msg, { 
            parse_mode: 'Markdown', 
            disable_web_page_preview: true 
          });
        } catch (e) {
          console.error(`Failed to send notification to ${chatId}:`, e.message);
        }
      }
    }

    saveData();
  }
}

function setupCommands() {
  bot.onText(/\/start/, (msg) => {
    const chatId = msg.chat.id;
    const text = 
      `👋 *Welcome to BEP20 & TRC20 USDT Monitor Bot*\n\n` +
      `Use these commands:\n\n` +
      `/add <addresses> - Add one or multiple addresses (space/comma/newline separated)\n` +
      `  Example: \`/add addr1 addr2 addr3\`\n\n` +
      `/bulk <addresses> - Bulk add many addresses (paste multiple lines)\n` +
      `  Example: \`/bulk\` then paste addresses on new lines\n\n` +
      `/check - Check USDT balance of ALL your addresses & get PDF report\n` +
      `  (Sorted highest → lowest · BEP20 & TRC20 on separate pages)\n\n` +
      `/list - Show all your monitored addresses\n` +
      `/remove <address> - Remove an address from monitoring\n` +
      `/removebulk <addresses> - Bulk remove many addresses\n` +
      `/clear - Remove ALL your addresses\n` +
      `/help - Show this help message`;
    
    bot.sendMessage(chatId, text, { parse_mode: 'Markdown' });
  });

  bot.onText(/\/help/, (msg) => {
    const chatId = msg.chat.id;
    const text = 
      `📖 *Help Guide*\n\n` +
      `*BEP20 addresses:* Start with 0x (BSC network)\n` +
      `*TRC20 addresses:* Start with T (Tron network)\n\n` +
      `*Single add:*\n` +
      `\`/add 0x55d398326f99059ff775485246999027b3197955\`\n\n` +
      `*Bulk add (separated by space / comma / newline):*\n` +
      `\`/add addr1 addr2 addr3\`\n` +
      `\`/add addr1,addr2,addr3\`\n\n` +
      `*Large bulk import (paste 100+ addresses):*\n` +
      `Send \`/bulk\` then paste all addresses line by line in ONE message.\n\n` +
      `*Balance check PDF:*\n` +
      `Send \`/check\` — aapko 2 separate PDFs milenge:\n` +
      `  🔵 BEP20-Balances.pdf  (saare BSC addresses, sorted HIGH → LOW)\n` +
      `  🟣 TRC20-Balances.pdf  (saare TRON addresses, sorted HIGH → LOW)\n\n` +
      `*How it works:*\n` +
      `The bot checks every ${POLL_INTERVAL/1000} seconds for new USDT transfers\n` +
      `on all your monitored addresses and notifies you instantly.`;
    
    bot.sendMessage(chatId, text, { parse_mode: 'Markdown' });
  });

  bot.onText(/^\/check(\s|$)/i, async (msg) => {
    const chatId = msg.chat.id;
    const myAddrs = data.addresses[chatId] || [];

    if (myAddrs.length === 0) {
      bot.sendMessage(
        chatId,
        `📋 Your monitoring list is empty.\n\nUse \`/add <address>\` or \`/bulk ...\` to add addresses first.`,
        { parse_mode: 'Markdown' }
      );
      return;
    }

    const bepList = myAddrs.filter(a => detectAddressType(a) === 'BEP20');
    const trcList = myAddrs.filter(a => detectAddressType(a) === 'TRC20');

    const statusMsg = await bot.sendMessage(
      chatId,
      `🔍 *Checking balances...*\n\n` +
      `Total: ${myAddrs.length} addresses  (BEP20: ${bepList.length} · TRC20: ${trcList.length})\n` +
      `Please wait...`,
      { parse_mode: 'Markdown' }
    );

    let progress = 0;
    const total = bepList.length + trcList.length;

    const updateProgress = async (added) => {
      progress += added;
      const pct = Math.floor((progress / Math.max(1, total)) * 100);
      try {
        await bot.editMessageText(
          `🔍 *Checking balances...*\n\n` +
          `Progress: ${progress}/${total}  (${pct}%)\n` +
          `BEP20: ${Math.min(progress, bepList.length)}/${bepList.length}  ·  TRC20: ${Math.max(0, progress - bepList.length)}/${trcList.length}`,
          { chat_id: chatId, message_id: statusMsg.message_id, parse_mode: 'Markdown' }
        );
      } catch {}
    };

    const bepRows = [];
    for (const addr of bepList) {
      const res = await getBep20UsdtBalance(addr);
      bepRows.push({ address: addr, balance: res.balance, error: res.error });
      await updateProgress(1);
    }

    const trcRows = [];
    for (const addr of trcList) {
      const res = await getTrc20UsdtBalance(addr);
      trcRows.push({ address: addr, balance: res.balance, error: res.error });
      await updateProgress(1);
    }

    const bepTotal = bepRows.reduce((s, r) => s + (r.balance || 0), 0);
    const trcTotal = trcRows.reduce((s, r) => s + (r.balance || 0), 0);
    const grand = bepTotal + trcTotal;

    const ts = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const pdfBepPath = path.join(__dirname, `bep20-balances-${chatId}-${ts}.pdf`);
    const pdfTrcPath = path.join(__dirname, `trc20-balances-${chatId}-${ts}.pdf`);

    const cleanup = () => {
      [pdfBepPath, pdfTrcPath].forEach(p => {
        try { if (fs.existsSync(p)) fs.unlinkSync(p); } catch {}
      });
    };

    try {
      await Promise.all([
        createBep20Pdf(bepRows, pdfBepPath),
        createTrc20Pdf(trcRows, pdfTrcPath)
      ]);

      const summaryText =
        `✅ *Balance Check Complete!*\n\n` +
        `💎 *Grand Total:* ${formatUsdt(grand)} USDT\n\n` +
        `🔵 *BEP20 (BSC):* ${bepList.length} addresses  ·  Total: ${formatUsdt(bepTotal)} USDT\n` +
        `🟣 *TRC20 (TRON):* ${trcList.length} addresses  ·  Total: ${formatUsdt(trcTotal)} USDT\n\n` +
        `📄 *2 PDF files attached below:*\n` +
        `  🔵 BEP20-Balances.pdf  (sorted high → low)\n` +
        `  🟣 TRC20-Balances.pdf  (sorted high → low)`;

      try { await bot.deleteMessage(chatId, statusMsg.message_id); } catch {}
      await bot.sendMessage(chatId, summaryText, { parse_mode: 'Markdown' });

      const dateStr = new Date().toISOString().slice(0, 10);
      let sentBep = false;
      let sentTrc = false;

      try {
        await bot.sendDocument(chatId, pdfBepPath, {
          caption: `🔵 BEP20 USDT Balances — ${bepList.length} addresses\nTotal: ${formatUsdt(bepTotal)} USDT  ·  ${new Date().toLocaleString()}`,
          disable_notification: false
        }, {
          filename: `BEP20-Balances-${dateStr}.pdf`,
          contentType: 'application/pdf'
        });
        sentBep = true;
      } catch (e) {
        console.error('Failed to send BEP20 PDF:', e.message);
      }

      try {
        await bot.sendDocument(chatId, pdfTrcPath, {
          caption: `🟣 TRC20 USDT Balances — ${trcList.length} addresses\nTotal: ${formatUsdt(trcTotal)} USDT  ·  ${new Date().toLocaleString()}`,
          disable_notification: false
        }, {
          filename: `TRC20-Balances-${dateStr}.pdf`,
          contentType: 'application/pdf'
        });
        sentTrc = true;
      } catch (e) {
        console.error('Failed to send TRC20 PDF:', e.message);
      }

      if (!sentBep || !sentTrc) {
        let msg = '';
        if (!sentBep) msg += `⚠️ BEP20 PDF send nahi ho paya. Saved locally: \`${pdfBepPath}\`\n`;
        if (!sentTrc) msg += `⚠️ TRC20 PDF send nahi ho paya. Saved locally: \`${pdfTrcPath}\`\n`;
        if (msg) await bot.sendMessage(chatId, msg, { parse_mode: 'Markdown' });
        return;
      }

      cleanup();
    } catch (e) {
      console.error('PDF creation error:', e);
      try {
        await bot.editMessageText(
          `❌ *Error generating report:* ${e.message}`,
          { chat_id: chatId, message_id: statusMsg.message_id, parse_mode: 'Markdown' }
        );
      } catch {
        await bot.sendMessage(chatId, `❌ *Error generating report:* ${e.message}`, { parse_mode: 'Markdown' });
      }
      cleanup();
    }
  });

  bot.onText(/^\/add(\s|$)/i, async (msg) => {
    const chatId = msg.chat.id;
    const text = msg.text || '';
    const addresses = extractAddresses(text);

    if (addresses.length === 0) {
      bot.sendMessage(
        chatId,
        `❌ Please provide address(es) after /add\n\n` +
        `*Single:*\n\`/add 0x55d398326f99059ff775485246999027b3197955\`\n\n` +
        `*Bulk (space / comma / newline):*\n` +
        `\`/add addr1 addr2 addr3\`\n` +
        `\`/add addr1,addr2,addr3\`\n\n` +
        `*For huge lists use:* \`/bulk <paste many lines>\``,
        { parse_mode: 'Markdown' }
      );
      return;
    }

    const res = await addAddressesForChat(chatId, addresses);
    bot.sendMessage(chatId, formatBulkResult(res), { parse_mode: 'Markdown' });
  });

  bot.onText(/^\/bulk(\s|$)/i, async (msg) => {
    const chatId = msg.chat.id;
    const text = msg.text || '';
    const addresses = extractAddresses(text);

    if (addresses.length === 0) {
      bot.sendMessage(
        chatId,
        `📦 *Bulk Import Mode*\n\n` +
        `Send \`/bulk\` followed by all addresses separated by:\n` +
        `  • space   • comma   • new line (best for 100+)\n\n` +
        `*Example (paste in ONE message):*\n` +
        `\`\`\`\n/bulk\n0x55d398326f99059ff775485246999027b3197955\nTR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t\n0xAbc123...\nTxyz987...\n\`\`\`\n\n` +
        `Unlimited addresses — sab ek saath add ho jayenge!`,
        { parse_mode: 'Markdown' }
      );
      return;
    }

    const res = await addAddressesForChat(chatId, addresses);
    bot.sendMessage(chatId, formatBulkResult(res), { parse_mode: 'Markdown' });
  });

  bot.onText(/^\/removebulk(\s|$)/i, async (msg) => {
    const chatId = msg.chat.id;
    const text = msg.text || '';
    const addresses = extractAddresses(text);

    if (addresses.length === 0) {
      bot.sendMessage(
        chatId,
        `❌ Please provide address(es) after /removebulk\n\n` +
        `Example: \`/removebulk addr1 addr2 addr3\``,
        { parse_mode: 'Markdown' }
      );
      return;
    }

    const { removed, notFound, invalid } = await removeAddressesForChat(chatId, addresses);
    bot.sendMessage(
      chatId,
      formatBulkResult({ added: removed, duplicates: notFound, invalid, action: 'Removed' }),
      { parse_mode: 'Markdown' }
    );
  });

  bot.onText(/\/list/, (msg) => {
    const chatId = msg.chat.id;
    const addrs = data.addresses[chatId] || [];
    
    if (addrs.length === 0) {
      bot.sendMessage(chatId, '📋 Your monitoring list is empty.\n\nUse `/add <address>` to add one.', { parse_mode: 'Markdown' });
      return;
    }

    let text = `📋 *Your Monitored Addresses* (${addrs.length})\n\n`;
    addrs.forEach((addr, i) => {
      const type = detectAddressType(addr);
      text += `${i + 1}. \`${addr}\`\n   *Network:* ${type || 'Unknown'}\n\n`;
    });

    bot.sendMessage(chatId, text, { parse_mode: 'Markdown' });
  });

  bot.onText(/\/remove\s+(\S+)/, (msg, match) => {
    const chatId = msg.chat.id;
    const address = match[1].trim();

    if (!data.addresses[chatId] || !data.addresses[chatId].includes(address)) {
      bot.sendMessage(
        chatId,
        `❌ Address not found in your list:\n\`${address}\``,
        { parse_mode: 'Markdown' }
      );
      return;
    }

    data.addresses[chatId] = data.addresses[chatId].filter(a => a !== address);
    
    const stillInUse = Object.values(data.addresses).some(list => list.includes(address));
    if (!stillInUse) {
      delete data.lastChecked[address];
    }
    
    saveData();

    bot.sendMessage(
      chatId,
      `🗑️ *Address Removed*\n\n` +
      `\`${address}\`\n\n` +
      `No longer monitoring this address.`,
      { parse_mode: 'Markdown' }
    );
  });

  bot.onText(/\/remove$/, (msg) => {
    const chatId = msg.chat.id;
    bot.sendMessage(
      chatId,
      `❌ Please provide an address to remove.\n\nUse \`/list\` to see your addresses.`,
      { parse_mode: 'Markdown' }
    );
  });

  bot.onText(/\/clear/, (msg) => {
    const chatId = msg.chat.id;
    const addrs = data.addresses[chatId] || [];
    
    if (addrs.length === 0) {
      bot.sendMessage(chatId, '⚠️ Your list is already empty.');
      return;
    }

    const removedAddresses = [...addrs];
    delete data.addresses[chatId];
    
    for (const addr of removedAddresses) {
      const stillInUse = Object.values(data.addresses).some(list => list.includes(addr));
      if (!stillInUse) {
        delete data.lastChecked[addr];
      }
    }
    
    saveData();

    bot.sendMessage(
      chatId,
      `🗑️ *Cleared All Addresses*\n\n` +
      `Removed ${removedAddresses.length} address(es) from monitoring.`,
      { parse_mode: 'Markdown' }
    );
  });
}

async function main() {
  loadData();
  
  if (!TELEGRAM_BOT_TOKEN) {
    console.error('ERROR: TELEGRAM_BOT_TOKEN is not set in .env file.');
    console.error('Get a bot token from @BotFather on Telegram.');
    process.exit(1);
  }

  console.log('Starting bot...');
  bot = new TelegramBot(TELEGRAM_BOT_TOKEN, { polling: true });

  setupCommands();
  console.log('✅ Telegram bot ready. Commands: /start /add /bulk /check /list /remove /removebulk /clear /help');

  checkAllAddresses().catch(e => console.error('Initial check error:', e.message));
  setInterval(() => {
    checkAllAddresses().catch(e => console.error('Poll error:', e.message));
  }, POLL_INTERVAL);
  
  console.log(`🔍 Polling every ${POLL_INTERVAL/1000}s for new transactions...`);
}

main().catch(e => {
  console.error('Fatal error:', e);
  process.exit(1);
});
