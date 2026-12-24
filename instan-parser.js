// ==========================================
// MODUL PARSER PDF INSTAN & SAMEDAY (MULTI-LAYOUT, MULTI-ITEM, ANTI-TIMPA RESI + ANTREAN BERTAHAP)
// Mendukung 51+ halaman resi & upload file PDF bertahap tanpa menimpa hasil sebelumnya
// ==========================================
const INSTAN_HEADER_BLACKLIST = /^(NO|NAMA\s*PRODUK|PRODUCT\s*NAME|PRODUK|SKU|SELLER\s*SKU|VARIASI|VARIAN|QTY|JUMLAH|PENGAMBILAN|KODE\s*PENGAMBILAN|PENERIMA|PENGIRIM|ALAMAT|NO\.?\s*RESI|NO\.?\s*PESANAN|NOMOR\s*ORDER|ORDER\s*ID|BERAT|ONGKIR|COD|NON[\-\s]*COD|CATATAN|TOTAL|SUBTOTAL|HALAMAN|PAGE|KECAMATAN|KOTA|KABUPATEN|PROVINSI|BATAS\s*KIRIM|METODE\s*PEMBAYARAN|IN\s*TRANSIT\s*BY|TOKOPEDIA|SHOP|PLUS)$/i;

function sanitizeLookalikeChars(str) {
  return String(str || '')
    .replace(/\u03A7/g, 'X')
    .replace(/\u03A5/g, 'Y')
    .replace(/\u0396/g, 'Z')
    .replace(/\u039D/g, 'N')
    .replace(/\u039F/g, 'O')
    .replace(/\u0391/g, 'A')
    .replace(/\u0392/g, 'B')
    .replace(/\u0395/g, 'E')
    .replace(/\u0399/g, 'I')
    .replace(/\u039A/g, 'K')
    .replace(/\u039C/g, 'M')
    .replace(/\u03A1/g, 'P')
    .replace(/\u03A4/g, 'T')
    .replace(/\u0397/g, 'H');
}

async function parsePdfInstan(e) {
  const files = Array.from(e.target.files || []);
  if (!files.length) return;
  
  const statusEl = document.getElementById('pdfStatusText');
  const debugBtn = document.getElementById('btnTogglePdfDebug');
  const debugBox = document.getElementById('rawPdfDebugBox');
  statusEl.innerText = "Membaca seluruh halaman PDF...";
  
  if (!Array.isArray(parsedOrdersBuffer)) {
    parsedOrdersBuffer = [];
  }
  if (typeof lastExtractedPdfRaw !== 'string') {
    lastExtractedPdfRaw = "";
  }
  
  const kloter = document.getElementById('inputKloter').value.trim();
  const ptCv = document.getElementById('inputPtCv').value.trim().toUpperCase();
  
  const aliasKeys = skuAliasList
    .map(a => sanitizeLookalikeChars(a.mentah).trim().toUpperCase())
    .filter(Boolean)
    .sort((a, b) => b.length - a.length);
  const utamaKeys = skuUtamaList
    .map(u => sanitizeLookalikeChars(u.kode).trim().toUpperCase())
    .filter(Boolean)
    .sort((a, b) => b.length - a.length);
  
  // Hitung nomor resi yang sudah ada di antrean sebelumnya supaya tidak bentrok
  const usedResiCounter = {};
  parsedOrdersBuffer.forEach(existing => {
    if (existing.resi) {
      usedResiCounter[existing.resi] = (usedResiCounter[existing.resi] || 0) + 1;
    }
  });
  
  const newlyParsedList = [];
  let batchRawText = "";
  let totalPagesRead = 0;
  
  try {
    for (let fIdx = 0; fIdx < files.length; fIdx++) {
      const file = files[fIdx];
      statusEl.innerText = `Membaca PDF (${fIdx + 1}/${files.length}): ${file.name}...`;
      const arrayBuffer = await file.arrayBuffer();
      const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
      
      for (let p = 1; p <= pdf.numPages; p++) {
        totalPagesRead++;
        const page = await pdf.getPage(p);
        const textContent = await page.getTextContent();
        
        const linesByY = {};
        textContent.items.forEach(item => {
          const y = Math.round(item.transform[5] / 4) * 4;
          if (!linesByY[y]) linesByY[y] = [];
          linesByY[y].push({ x: item.transform[4], str: item.str });
        });
        
        const sortedY = Object.keys(linesByY).map(Number).sort((a, b) => b - a);
        const pageLines = sortedY
          .map(y => linesByY[y].sort((a, b) => a.x - b.x).map(i => i.str).join(' ').replace(/\s+/g, ' ').trim())
          .filter(Boolean);
        
        const fullPageText = sanitizeLookalikeChars(pageLines.join('\n'));
        batchRawText += `=== FILE: ${file.name} | HAL ${p} ===\n${fullPageText}\n\n`;
        
        let kurirRaw = "INSTAN & SAMEDAY";
        if (/anteraja/i.test(fullPageText)) kurirRaw = "AnterAja SameDay";
        else if (/gosend|go-send/i.test(fullPageText)) kurirRaw = "GoSend Instant/SameDay";
        else if (/grabexpress|grab/i.test(fullPageText)) kurirRaw = "GrabExpress";
        else if (/spx/i.test(fullPageText)) kurirRaw = "SPX Instant/SameDay";
        else if (/tokopedia\s*plus/i.test(fullPageText)) kurirRaw = "Tokopedia PLUS Instant";
        
        // 1. Ekstrak Nomor Resi / Booking ID
        let resiVal = "";
        const resiPatterns = [
          /(?:No\.?\s*Resi|Tracking\s*(?:ID|Number|No)|AWB|Kode\s*Booking|Booking\s*ID)\s*[:#]?\s*([A-Z0-9\-]{8,30})/i,
          /\b(1100\d{10,16}|1000\d{10,16})\b/,
          /\b(GK-\d{8,16}|GS-\d{8,16}|GRB-[A-Z0-9\-]{6,22}|SPXID[A-Z0-9]{8,20}|JX\d{8,16}|JY\d{8,16}|TKP[A-Z0-9\-]{6,20})\b/i
        ];
        for (const rx of resiPatterns) {
          const m = fullPageText.match(rx);
          if (m && m[1]) {
            resiVal = m[1].trim().toUpperCase();
            break;
          }
        }
        
        // 2. Ekstrak Nomor Order / Pesanan
        let orderVal = "";
        const orderPatterns = [
          /(?:Nomor\s*Order|No\.?\s*Pesanan|Order\s*(?:ID|No|Number)|Pesanan)\s*[:#]?\s*([A-Z0-9\-\/]{8,30})/i,
          /\b(26\d{4}[A-Z0-9]{8,12})\b/,
          /\b(58\d{14,18})\b/
        ];
        for (const rx of orderPatterns) {
          const m = fullPageText.match(rx);
          if (m && m[1]) {
            orderVal = m[1].trim().toUpperCase();
            break;
          }
        }
        
        if (!resiVal && orderVal) resiVal = orderVal;
        if (!resiVal) resiVal = `INSTAN-F${parsedOrdersBuffer.length + newlyParsedList.length + 1}-HAL${p}`;
        if (!orderVal) orderVal = resiVal;
        
        // Cegah 2 halaman berbeda tertimpa jika kebetulan teks resinya terbaca sama
        if (usedResiCounter[resiVal]) {
          usedResiCounter[resiVal]++;
          resiVal = `${resiVal}-P${p}`;
        } else {
          usedResiCounter[resiVal] = 1;
        }
        
        const foundItemsInPage = [];
        
        // ============================================================
        // JALUR A: LABEL TOKOPEDIA PLUS (Memiliki kolom "Seller SKU")
        // ============================================================
        if (/SELLER\s*SKU/i.test(fullPageText)) {
          const sellerHeaderIdx = pageLines.findIndex(l => /SELLER\s*SKU/i.test(l));
          let footerIdx = pageLines.findIndex((l, i) => i > sellerHeaderIdx && /(?:QTY\s*TOTAL|TOKOPEDIA\s*SHOP|ORDER\s*ID)/i.test(l));
          if (footerIdx === -1) footerIdx = pageLines.length;
          
          const itemAreaLines = pageLines.slice(sellerHeaderIdx + 1, footerIdx).map(l => sanitizeLookalikeChars(l).toUpperCase());
          
          itemAreaLines.forEach((uLine, idx) => {
            const tokens = uLine.match(/\b[A-Z]{2,8}[\-\+\(][A-Z0-9\-\+\(\)]{1,20}\b/g) || [];
            const validTokens = tokens.filter(t => t !== resiVal && t !== orderVal && !INSTAN_HEADER_BLACKLIST.test(t));
            if (validTokens.length > 0) {
              const chosenSku = validTokens.length >= 2 ? validTokens[1] : validTokens[0];
              let qty = 1;
              const endNum = uLine.match(/(?:^|\s)(\d{1,3})\s*$/);
              if (endNum && parseInt(endNum[1], 10) > 0 && parseInt(endNum[1], 10) < 500) {
                qty = parseInt(endNum[1], 10);
              } else if (itemAreaLines[idx + 1] && /^\d{1,3}$/.test(itemAreaLines[idx + 1].trim())) {
                qty = parseInt(itemAreaLines[idx + 1].trim(), 10);
              }
              foundItemsInPage.push({ rawSku: chosenSku, qty: qty });
            }
          });
        } else {
          // ============================================================
          // JALUR B: LABEL SHOPEE / ANTERAJA / SPX / GOSEND / GRAB
          // ============================================================
          let startTableIdx = 0;
          for (let i = 0; i < pageLines.length; i++) {
            if (/(?:NAMA\s*PRODUK|PRODUCT\s*NAME|VARIASI|SKU|QTY)/i.test(pageLines[i]) && pageLines[i].length < 85) {
              startTableIdx = i + 1;
              break;
            }
          }
          
          for (let lineIdx = startTableIdx; lineIdx < pageLines.length; lineIdx++) {
            const cleanLine = sanitizeLookalikeChars(pageLines[lineIdx]);
            const upperLine = cleanLine.toUpperCase();
            
            if (/^(PESAN\s*:|CATATAN|TOTAL\s*PESANAN|SUBTOTAL|METODE\s*PEMBAYARAN|TERIMA\s*KASIH)/i.test(upperLine)) break;
            if (INSTAN_HEADER_BLACKLIST.test(upperLine.trim())) continue;
            
            const lineMatches = [];
            
            // 1. Kode mentah bertanda hubung/kurung (XYZ-002, XYZ-003, XYZ-004, HL50(2+1), JLP-1)
            const regexFullCodes = /\b([A-Z]{2,8}[\-\(][A-Z0-9\-\+\(\)]{1,20})\b/g;
            let mFull;
            while ((mFull = regexFullCodes.exec(upperLine)) !== null) {
              const code = mFull[1].toUpperCase();
              if (code !== resiVal && code !== orderVal && !INSTAN_HEADER_BLACKLIST.test(code)) {
                lineMatches.push({ token: code, index: mFull.index });
              }
            }
            
            // 2. Kode di dalam kurung siku [...] seperti [HL 50(2+1)]
            if (lineMatches.length === 0) {
              const bracketMatch = upperLine.match(/\[([A-Z0-9\s\-\+\(\)\/]{2,25})\]/);
              if (bracketMatch && !INSTAN_HEADER_BLACKLIST.test(bracketMatch[1].trim())) {
                lineMatches.push({
                  token: bracketMatch[1].replace(/\s+/g, '').toUpperCase(),
                  index: bracketMatch.index || 0
                });
              }
            }
            
            // 3. Exact Match di Kamus Alias tanpa tanda hubung
            if (lineMatches.length === 0) {
              for (const aKey of aliasKeys) {
                const escaped = aKey.replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&');
                const rx = new RegExp(`(?:^|[^A-Z0-9\\-])(${escaped})(?=$|[^A-Z0-9\\-])`, 'i');
                const m = upperLine.match(rx);
                if (m) {
                  lineMatches.push({ token: m[1].toUpperCase(), index: m.index || 0 });
                  break;
                }
              }
            }
            
            // 4. SKU Utama langsung tanpa tanda hubung (misal: XYZO, XYZF, XYZ, HL50)
            if (lineMatches.length === 0) {
              for (const uKey of utamaKeys) {
                const escaped = uKey.replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&');
                const rx = new RegExp(`(?:^|[^A-Z0-9\\-])(${escaped}\\d*)(?=$|[^A-Z0-9\\-])`, 'i');
                const m = upperLine.match(rx);
                if (m) {
                  lineMatches.push({ token: m[1].toUpperCase(), index: m.index || 0 });
                  break;
                }
              }
            }
            
            lineMatches.forEach((lm, mIdx) => {
              const nextIndex = lineMatches[mIdx + 1] ? lineMatches[mIdx + 1].index : upperLine.length;
              const segmentAfter = upperLine.slice(lm.index + lm.token.length, nextIndex);
              const cleanSegment = segmentAfter.replace(/\b\d+\s*(?:GR|GRAM|KG|ML|PCS|BTL|PACK)\b/gi, '');
              
              let qty = 1;
              const endNumMatch = cleanSegment.match(/(?:^|\s|\||X|\*)(\d{1,3})\s*$/i);
              if (endNumMatch && parseInt(endNumMatch[1], 10) > 0 && parseInt(endNumMatch[1], 10) < 500) {
                qty = parseInt(endNumMatch[1], 10);
              } else if (mIdx === lineMatches.length - 1) {
                for (let offset = 1; offset <= 2; offset++) {
                  if (pageLines[lineIdx + offset]) {
                    const nextLine = pageLines[lineIdx + offset].trim();
                    if (/^\d{1,3}$/.test(nextLine)) {
                      qty = parseInt(nextLine, 10);
                      break;
                    }
                  }
                }
              }
              
              foundItemsInPage.push({ rawSku: lm.token, qty: qty });
            });
          }
        }
        
        newlyParsedList.push({
          sumber: 'Instan',
          no_order: `${orderVal} (Hal ${p})`,
          resi: resiVal,
          ekspedisi_raw: kurirRaw,
          ekspedisi_group: 'INSTAN & SAMEDAY',
          raw_items: foundItemsInPage,
          kloter: kloter,
          pt_cv: ptCv
        });
      }
    }
    
    // GABUNGKAN KE ANTREAN YANG SUDAH ADA (TIDAK MENIMPA FILE SEBELUMNYA)
    parsedOrdersBuffer = parsedOrdersBuffer.concat(newlyParsedList);
    lastExtractedPdfRaw = (lastExtractedPdfRaw ? lastExtractedPdfRaw + "\n" : "") + batchRawText;
    
    // Reset input file agar langsung bisa pilih file PDF ke-2, ke-3, dst.
    e.target.value = '';
    
    statusEl.innerText = `Berhasil! +${totalPagesRead} halaman (+${newlyParsedList.length} resi) masuk antrean -> Total antrean sekarang: ${parsedOrdersBuffer.length} resi.`;
    debugBtn.classList.remove('hidden');
    debugBox.innerText = lastExtractedPdfRaw;
    recalculateParsedBuffer();
  } catch (err) {
    console.error(err);
    statusEl.innerText = "Gagal membaca PDF: " + err.message;
    alert("Gagal membaca PDF: " + err.message);
    e.target.value = '';
  }
}