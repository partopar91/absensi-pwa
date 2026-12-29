import jsPDF from 'jspdf'
import autoTable from 'jspdf-autotable'
import {
  ALFA_PENALTY_RP,
  buildHolidayMapForPdf,
  buildTakeHomePayBannerPng,
  collectAutoAlfaDates,
  formatNamaBulan,
  getEmployeeIdCandidates,
  getLeaveApprovalState,
  getLeaveEntryCategory,
  getLeaveEntryDates,
  getPreviousMonthYm,
  parseTimeToSec,
  resolveOutFromSecForDate,
  sanitizeFilePart,
  terbilangRupiah,
  toIsoDateOnly,
  toWibIsoDate,
} from './pdfShared'

export async function generateSlipGajiPdf({
  sb,
  emp,
  selectedBranch,
  selectedSlipMonth,
}) {
  const idCandidates = getEmployeeIdCandidates(emp)

  const prevMonthYm = getPreviousMonthYm(selectedSlipMonth)
  const [pYear, pMonth] = prevMonthYm.split('-')
  const pLastDay = new Date(Number(pYear), Number(pMonth), 0).getDate()
  const prevStartDate = `${prevMonthYm}-01`
  const prevEndDate = `${prevMonthYm}-${String(pLastDay).padStart(2, '0')}`

  const [
    { data: attData, error: attErr },
    { data: lvData, error: lvErr },
    { data: lvReqData },
    { data: setData },
    { data: outScheduleData },
    { data: holidayData },
    { data: salaryData, error: salaryErr },
    { data: loanData, error: loanErr },
    { data: bpjsKes, error: bpjsKesErr },
    { data: bpjsTk, error: bpjsTkErr },
  ] = await Promise.all([
    sb
      .from('attendance')
      .select('*')
      .in('employee_id', idCandidates)
      .gte('tanggal', prevStartDate)
      .lte('tanggal', prevEndDate)
      .order('tanggal', { ascending: true }),
    sb.from('leaves').select('*').in('employee_id', idCandidates),
    sb.from('leave_requests').select('*').in('employee_id', idCandidates),
    sb.from('settings').select('out_from').maybeSingle(),
    sb
      .from('out_schedules')
      .select('start_date, end_date, out_from')
      .order('start_date', { ascending: true }),
    sb.from('holidays').select('*').order('start_date', { ascending: true }),
    sb
      .from('employee_salaries')
      .select(
        'gaji_pokok, tunjangan_jabatan, tunjangan_hadir, makan_transport, insentif_kinerja, pph_21'
      )
      .eq('employee_id', emp.id)
      .maybeSingle(),
    sb
      .from('employee_loans')
      .select('saldo_pinjaman, angsuran, status, updated_at')
      .eq('employee_id', emp.id)
      .eq('status', 'aktif')
      .order('updated_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
    sb
      .from('employee_bpjs_kesehatan')
      .select('no_bpjs_kesehatan, premi')
      .eq('employee_id', emp.id)
      .maybeSingle(),
    sb
      .from('employee_bpjs_tk')
      .select(
        'no_bpjs_tk, bpjs_jkk, bpjs_kematian, subsidi_bpjs_tk, potongan_bpjs_tk, subsidi_bpjs_pensiun, potongan_bpjs_pensiun'
      )
      .eq('employee_id', emp.id)
      .maybeSingle(),
  ])

  if (attErr || lvErr) {
    throw new Error(
      attErr?.message || lvErr?.message || 'Gagal mengambil data potongan absensi.'
    )
  }
  if (salaryErr || loanErr || bpjsKesErr || bpjsTkErr) {
    throw new Error(
      salaryErr?.message ||
        loanErr?.message ||
        bpjsKesErr?.message ||
        bpjsTkErr?.message ||
        'Gagal membaca data gaji / pinjaman / BPJS.'
    )
  }

  const outFromSec = parseTimeToSec(setData?.out_from, 17 * 3600)
  const leaves = [...(lvData || []), ...(lvReqData || [])]

  const leaveByDate = new Map()
  for (const l of leaves) {
    const cat = getLeaveEntryCategory(l)
    const accState = getLeaveApprovalState(l)
    for (const dt of getLeaveEntryDates(l)) {
      if (!leaveByDate.has(dt)) {
        leaveByDate.set(dt, {
          ...l,
          _date: dt,
          _kategori: cat,
          _accState: accState,
        })
      }
    }
  }

  const existingSlipDates = new Set(
    (attData || []).map((r) => toIsoDateOnly(r.tanggal))
  )
  const slipRows = [...(attData || [])]
  for (const [dt, lvEntry] of leaveByDate.entries()) {
    if (dt >= prevStartDate && dt <= prevEndDate && !existingSlipDates.has(dt)) {
      existingSlipDates.add(dt)
      slipRows.push({
        id: `leave-slip-${dt}`,
        tanggal: dt,
        masuk_at: null,
        pulang_at: null,
        late_minutes: 0,
        status: '',
        approval_status: '',
        early_out_status: '',
        early_out_approval: '',
        no_in_status: '',
        no_in_approval: '',
        no_out_status: '',
        no_out_approval: '',
        field_in_approval: '',
        field_out_approval: '',
        _leaveEntry: lvEntry,
      })
    }
  }

  let potonganAbsensi = 0
  for (const r of slipRows) {
    const tgl = toIsoDateOnly(r.tanggal)
    const izinHariIni = r._leaveEntry || leaveByDate.get(tgl)
    const jenisIzin = String(izinHariIni?._kategori || '').trim().toLowerCase()
    const isSakit = jenisIzin === 'sakit'
    const isPerjadin =
      jenisIzin === 'perjalanan dinas' || jenisIzin === 'perjadin'
    const isCuti = jenisIzin === 'cuti'
    const isTidakMasukIzin = jenisIzin === 'tidak masuk'
    const adaIzin = isSakit || isPerjadin || isCuti
    const adaIjinSemua = adaIzin || isTidakMasukIzin
    const isApprovedLeave =
      adaIjinSemua &&
      (izinHariIni?._accState || getLeaveApprovalState(izinHariIni)) === 'ACC'

    const rawStatus = String(r.status || '').trim()
    const statusLower = rawStatus.toLowerCase()
    const approvalLower = String(r.approval_status || '').trim().toLowerCase()

    const isFieldIn =
      !adaIzin &&
      !isTidakMasukIzin &&
      (statusLower === 'lapangan' ||
        statusLower === 'lapangan acc' ||
        Boolean(r.is_field_in) ||
        Boolean(r.field_in))
    const fieldInApprovalLower = String(
      r.field_in_approval || approvalLower || ''
    )
      .trim()
      .toLowerCase()
    const isApprovedFieldIn =
      isFieldIn &&
      (fieldInApprovalLower === 'disetujui' || statusLower === 'lapangan acc')

    const earlyStatusLower = String(r.early_out_status || '')
      .trim()
      .toLowerCase()
    const earlyApprovalLower = String(r.early_out_approval || '')
      .trim()
      .toLowerCase()

    const isFieldOut =
      !adaIzin &&
      !isTidakMasukIzin &&
      (earlyStatusLower === 'lapangan' ||
        earlyStatusLower === 'lapangan acc' ||
        Boolean(r.is_field_out) ||
        Boolean(r.field_out))
    const fieldOutApprovalLower = String(
      r.field_out_approval || earlyApprovalLower || ''
    )
      .trim()
      .toLowerCase()
    const isApprovedFieldOut =
      isFieldOut &&
      (fieldOutApprovalLower === 'disetujui' ||
        earlyStatusLower === 'lapangan acc')

    const isLateRecord =
      !isFieldIn &&
      ((r.late_minutes || 0) > 0 ||
        statusLower === 'terlambat' ||
        statusLower === 'terlambat acc')
    const isApprovedLate =
      isLateRecord &&
      (approvalLower === 'disetujui' || statusLower === 'terlambat acc')

    let jamPulangDetik = null
    if (r.pulang_at) {
      const partsWib = new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Asia/Jakarta',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false,
      })
        .format(new Date(r.pulang_at))
        .split(':')
      jamPulangDetik =
        Number(partsWib[0]) * 3600 +
        Number(partsWib[1]) * 60 +
        Number(partsWib[2] || 0)
    }

    const rowOutFromSec = resolveOutFromSecForDate(
      tgl,
      outFromSec,
      outScheduleData || []
    )

    const isEarlyOutRecord =
      !adaIzin &&
      !isTidakMasukIzin &&
      !isFieldOut &&
      ((jamPulangDetik !== null && jamPulangDetik < rowOutFromSec) ||
        earlyStatusLower === 'pulang cepat' ||
        earlyStatusLower === 'pulang cepat acc')
    const isApprovedEarlyOut =
      isEarlyOutRecord &&
      (earlyApprovalLower === 'disetujui' ||
        earlyStatusLower === 'pulang cepat acc')

    const tidakAbsenPagi = !r.masuk_at && !adaIzin && !isTidakMasukIzin
    const tidakAbsenSore =
      Boolean(r.masuk_at) && !r.pulang_at && !adaIzin && !isTidakMasukIzin
    const tidakMasuk = (!r.masuk_at && !r.pulang_at && !adaIzin) || isTidakMasukIzin

    const noInApprovalLower = String(r.no_in_approval || '').trim().toLowerCase()
    const noOutApprovalLower = String(r.no_out_approval || '').trim().toLowerCase()

    if (isLateRecord && !isApprovedLate) potonganAbsensi += 10000
    if (isEarlyOutRecord && !isApprovedEarlyOut) potonganAbsensi += 10000
    if (adaIjinSemua) {
      if (!isApprovedLeave) potonganAbsensi += ALFA_PENALTY_RP
    } else if (tidakMasuk) {
      potonganAbsensi += ALFA_PENALTY_RP
    }
    if (tidakAbsenPagi && noInApprovalLower !== 'disetujui') potonganAbsensi += 5000
    if (tidakAbsenSore && noOutApprovalLower !== 'disetujui') potonganAbsensi += 5000
    if (isFieldIn && !isApprovedFieldIn) potonganAbsensi += 5000
    if (isFieldOut && !isApprovedFieldOut) potonganAbsensi += 5000
  }

  const holidayMapSlip = buildHolidayMapForPdf(
    holidayData || [],
    selectedBranch?.id || ''
  )
  const alfaDatesSlip = collectAutoAlfaDates({
    emp,
    startDate: prevStartDate,
    endDate: prevEndDate,
    todayWibIso: toWibIsoDate(),
    holidayMap: holidayMapSlip,
    coveredDatesSet: existingSlipDates,
  })
  potonganAbsensi += alfaDatesSlip.length * ALFA_PENALTY_RP

  const premiBpjsKes = Number(bpjsKes?.premi ?? 0)
  const gajiPokok = Number(salaryData?.gaji_pokok ?? 0)
  const tunjanganJabatan = Number(salaryData?.tunjangan_jabatan ?? 0)
  const tunjanganHadir = Number(salaryData?.tunjangan_hadir ?? 0)
  const makanTransport = Number(salaryData?.makan_transport ?? 0)
  const insentifKinerja = Number(salaryData?.insentif_kinerja ?? 0)

  const grossItems = [
    ['Gaji Pokok', gajiPokok],
    ['Tunjangan Jabatan', tunjanganJabatan],
    ['Tunjangan Hadir', tunjanganHadir],
    ['Makan & Transport', makanTransport],
  ]
  if (insentifKinerja > 0) {
    grossItems.push(['Insentif Kinerja', insentifKinerja])
  }
  const totalGross =
    gajiPokok +
    tunjanganJabatan +
    tunjanganHadir +
    makanTransport +
    (insentifKinerja > 0 ? insentifKinerja : 0)

  const subBpjsPensiun = Number(bpjsTk?.subsidi_bpjs_pensiun ?? 0)
  const subBpjsKesehatan = Math.round(premiBpjsKes * 0.8)
  const subBpjsTk = Number(bpjsTk?.subsidi_bpjs_tk ?? 0)
  const subBpjsKematian = Number(bpjsTk?.bpjs_kematian ?? 0)
  const subBpjsJkk = Number(bpjsTk?.bpjs_jkk ?? 0)
  const totalSubsidi =
    subBpjsPensiun +
    subBpjsKesehatan +
    subBpjsTk +
    subBpjsKematian +
    subBpjsJkk

  const potBpjsPensiun = Number(bpjsTk?.potongan_bpjs_pensiun ?? 0)
  const potBpjsKesehatan = Math.round(premiBpjsKes * 0.2)
  const potBpjsTk = Number(bpjsTk?.potongan_bpjs_tk ?? 0)
  const saldoPinjamanKaryawan = Number(loanData?.saldo_pinjaman ?? 0)
  const pinjamanKaryawan = Number(loanData?.angsuran ?? 0)
  const pph21 = Number(salaryData?.pph_21 ?? 0)
  const totalPotonganNetto =
    potBpjsPensiun +
    potBpjsKesehatan +
    potBpjsTk +
    potonganAbsensi +
    pinjamanKaryawan +
    pph21

  const takeHomePay = totalGross - totalPotonganNetto
  const fmtNum = (v) => Number(v || 0).toLocaleString('id-ID')
  const fmtRp = (v) => `Rp ${fmtNum(v)}`

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' })
  const pageW = doc.internal.pageSize.getWidth()
  const margin = 14

  doc.setFillColor(14, 165, 233)
  doc.circle(margin + 9, 22, 9, 'F')
  doc.setFillColor(255, 255, 255)
  doc.rect(margin + 5.5, 18.5, 7, 7, 'F')

  doc.setTextColor(15, 23, 42)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(12.5)
  doc.text('PT BPR BALUNG', margin + 23, 19.5)
  doc.text('ARTHA GUNA', margin + 23, 25.5)

  doc.setFontSize(15)
  doc.text('SLIP GAJI', pageW - margin, 19.5, { align: 'right' })
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(9.5)
  doc.setTextColor(100, 116, 139)
  doc.text(`Periode : ${formatNamaBulan(selectedSlipMonth)}`, pageW - margin, 25.5, {
    align: 'right',
  })

  doc.setDrawColor(14, 165, 233)
  doc.setLineWidth(1)
  doc.line(margin, 35, pageW - margin, 35)

  const infoTop = 40.5
  const infoH = 27
  doc.setFillColor(241, 245, 249)
  doc.roundedRect(margin, infoTop, pageW - margin * 2, infoH, 3, 3, 'F')
  doc.setTextColor(30, 41, 59)
  doc.setFontSize(8.8)

  const leftLabelX = margin + 5
  const leftColonX = margin + 24
  const leftValX = margin + 27

  const rightLabelX = pageW / 2 + 2
  const rightColonX = pageW / 2 + 44
  const rightValX = pageW / 2 + 47

  const cabangSlip =
    selectedBranch?.nama ||
    emp.employee_branches?.[0]?.branches?.nama ||
    '-'
  const rekeningSlip = emp.no_rekening
    ? String(emp.no_rekening).toUpperCase().startsWith('BCA')
      ? String(emp.no_rekening)
      : `BCA - ${emp.no_rekening}`
    : 'BCA -'

  const noBpjsKes = bpjsKes?.no_bpjs_kesehatan || '-'
  const noBpjsTk = bpjsTk?.no_bpjs_tk || '-'

  const leftRows = [
    ['Nama', emp.nama || '-'],
    ['NIP', emp.nip || '-'],
    ['Jabatan', emp.jabatan || '-'],
    ['Cabang', cabangSlip],
  ]
  const rightRows = [
    ['No. Rekening', rekeningSlip],
    ['No. BPJS Kesehatan', noBpjsKes],
    ['No. BPJS Tenaga Kerja', noBpjsTk],
    ['Saldo Pinjaman Karyawan', fmtRp(saldoPinjamanKaryawan)],
  ]

  const infoRowStep = 5.6
  const firstRowY = infoTop + 6.2

  leftRows.forEach(([label, val], idx) => {
    const y = firstRowY + idx * infoRowStep
    doc.text(label, leftLabelX, y)
    doc.text(':', leftColonX, y)
    doc.text(String(val), leftValX, y)
  })

  rightRows.forEach(([label, val], idx) => {
    const y = firstRowY + idx * infoRowStep
    doc.text(label, rightLabelX, y)
    doc.text(':', rightColonX, y)
    doc.text(String(val), rightValX, y)
  })

  const gap = 4.5
  const colW = (pageW - margin * 2 - gap * 2) / 3
  const cardTop = 72.5
  const cardH = 59

  const drawCard = (x, title, items, totalVal, _lipRgb, headerBgRgb, totalBgRgb) => {
    const headerH = 10.5
    const r = 3
    const padX = 3.8
    const amountGap = 3.2
    const minLabelRoom = 19.5

    doc.setFillColor(248, 250, 252)
    doc.roundedRect(x, cardTop, colW, cardH, r, r, 'F')

    doc.setFillColor(headerBgRgb[0], headerBgRgb[1], headerBgRgb[2])
    doc.roundedRect(x, cardTop, colW, headerH, r, r, 'F')
    doc.rect(x, cardTop + headerH - r, colW, r, 'F')

    doc.setDrawColor(203, 213, 225)
    doc.setLineWidth(0.35)
    doc.roundedRect(x, cardTop, colW, cardH, r, r, 'S')

    doc.setDrawColor(203, 213, 225)
    doc.setLineWidth(0.3)
    doc.line(x, cardTop + headerH, x + colW, cardTop + headerH)

    doc.setTextColor(15, 23, 42)
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(7.5)
    doc.text(title, x + colW / 2, cardTop + 6.9, { align: 'center' })

    let numFontSize = 7.0
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(numFontSize)
    let maxNumW = Math.max(
      ...items.map(([, numVal]) => doc.getTextWidth(fmtNum(numVal))),
      doc.getTextWidth(fmtNum(totalVal))
    )
    const rpW = doc.getTextWidth('Rp')
    const maxAllowedNumW = Math.max(
      10,
      colW - padX * 2 - minLabelRoom - amountGap - rpW
    )
    while (maxNumW > maxAllowedNumW && numFontSize > 6.1) {
      numFontSize -= 0.2
      doc.setFontSize(numFontSize)
      maxNumW = Math.max(
        ...items.map(([, numVal]) => doc.getTextWidth(fmtNum(numVal))),
        doc.getTextWidth(fmtNum(totalVal))
      )
    }
    const effectiveNumW = Math.min(maxNumW, maxAllowedNumW)
    const rpColX = Math.max(
      x + padX + minLabelRoom,
      x + colW - padX - effectiveNumW - amountGap - rpW
    )

    let y = cardTop + 15.2
    const rowStep = 4.55
    for (const [label, numVal] of items) {
      doc.setFont('helvetica', 'normal')
      const maxLabelW = rpColX - (x + padX) - 1.5
      let labelSize = 7.0
      doc.setFontSize(labelSize)
      while (doc.getTextWidth(label) > maxLabelW && labelSize > 5.8) {
        labelSize -= 0.2
        doc.setFontSize(labelSize)
      }

      doc.setTextColor(51, 65, 85)
      doc.text(label, x + padX, y)

      doc.setFont('helvetica', 'normal')
      doc.setFontSize(numFontSize)
      doc.setTextColor(15, 23, 42)
      doc.text('Rp', rpColX, y)
      doc.text(fmtNum(numVal), x + colW - padX, y, { align: 'right' })
      y += rowStep
    }

    const totalBarY = cardTop + cardH - 10.5
    doc.setFillColor(totalBgRgb[0], totalBgRgb[1], totalBgRgb[2])
    doc.roundedRect(x + 2, totalBarY, colW - 4, 8.5, 2, 2, 'F')

    const totalFontSize = Math.min(7.8, numFontSize + 0.6)
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(totalFontSize)
    doc.setTextColor(15, 23, 42)
    doc.text('Total', x + padX, totalBarY + 5.7)
    doc.text('Rp', rpColX, totalBarY + 5.7)
    doc.text(fmtNum(totalVal), x + colW - padX, totalBarY + 5.7, { align: 'right' })
  }

  drawCard(
    margin,
    'PENGHASILAN GROSS',
    grossItems,
    totalGross,
    [2, 132, 199],
    [186, 230, 253],
    [224, 242, 254]
  )

  drawCard(
    margin + colW + gap,
    'SUBSIDI PERUSAHAAN',
    [
      ['BPJS Pensiun', subBpjsPensiun],
      ['BPJS Kesehatan', subBpjsKesehatan],
      ['BPJS Tenaga Kerja', subBpjsTk],
      ['BPJS Kematian', subBpjsKematian],
      ['BPJS JKK', subBpjsJkk],
    ],
    totalSubsidi,
    [30, 64, 175],
    [191, 219, 254],
    [219, 234, 254]
  )

  drawCard(
    margin + (colW + gap) * 2,
    'POTONGAN NETTO',
    [
      ['BPJS Pensiun', potBpjsPensiun],
      ['BPJS Kesehatan', potBpjsKesehatan],
      ['BPJS Tenaga Kerja', potBpjsTk],
      ['Potongan Absensi', potonganAbsensi],
      ['Pinjaman Karyawan', pinjamanKaryawan],
      ['PPh 21', pph21],
    ],
    totalPotonganNetto,
    [15, 23, 42],
    [203, 213, 225],
    [226, 232, 240]
  )

  const bannerY = cardTop + cardH + 5.5
  const bannerW = pageW - margin * 2
  const bannerH = 20
  const bannerPng = buildTakeHomePayBannerPng(
    bannerW,
    bannerH,
    fmtRp(takeHomePay),
    terbilangRupiah(takeHomePay)
  )

  if (bannerPng) {
    doc.addImage(bannerPng, 'PNG', margin, bannerY, bannerW, bannerH)
  } else {
    doc.setFillColor(2, 132, 199)
    doc.roundedRect(margin, bannerY, bannerW, bannerH, 4, 4, 'F')
    doc.setTextColor(255, 255, 255)
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(8.5)
    doc.text('TAKE HOME PAY', pageW / 2, bannerY + 6.5, { align: 'center' })
    doc.setFontSize(13.5)
    doc.text(fmtRp(takeHomePay), pageW / 2, bannerY + 14.5, { align: 'center' })
    doc.setFont('helvetica', 'italic')
    doc.setFontSize(7.5)
    doc.text(terbilangRupiah(takeHomePay), pageW / 2, bannerY + 21, {
      align: 'center',
    })
  }

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(7.8)
  doc.setTextColor(100, 116, 139)
  doc.text(
    'Dokumen digital ini sah dan diterbitkan otomatis oleh sistem tanpa tanda tangan maupun cap basah; harap jaga kerahasiaan data.',
    pageW / 2,
    bannerY + bannerH + 7.5,
    { align: 'center', maxWidth: pageW - margin * 2 }
  )

  const safeName = sanitizeFilePart(emp.nama)
  doc.save(`Slip_Gaji_${safeName}_${selectedSlipMonth}.pdf`)
}

export async function generateSlipThrPdf({
  sb,
  emp,
  selectedBranch,
  tahunThr,
}) {
  const { data: salaryData, error: salaryErr } = await sb
    .from('employee_salaries')
    .select('thr, pph_21_thr')
    .eq('employee_id', emp.id)
    .maybeSingle()

  if (salaryErr) {
    throw new Error(
      'Gagal membaca data THR. Pastikan kolom thr sudah tersedia di database.'
    )
  }

  const nominalThr = Number(salaryData?.thr ?? 0)
  const pph21Thr = Number(salaryData?.pph_21_thr ?? 0)
  const totalDiterima = Math.max(0, nominalThr - pph21Thr)

  const fmtNum = (v) => Number(v || 0).toLocaleString('id-ID')
  const fmtRp = (v) => `Rp ${fmtNum(v)}`

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' })
  const pageW = doc.internal.pageSize.getWidth()
  const margin = 14

  doc.setFillColor(217, 119, 6)
  doc.circle(margin + 9, 22, 9, 'F')
  doc.setFillColor(255, 255, 255)
  doc.rect(margin + 5.5, 18.5, 7, 7, 'F')

  doc.setTextColor(15, 23, 42)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(12.5)
  doc.text('PT BPR BALUNG', margin + 23, 19.5)
  doc.text('ARTHA GUNA', margin + 23, 25.5)

  doc.setFontSize(15)
  doc.text('SLIP THR', pageW - margin, 19.5, { align: 'right' })
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(9.5)
  doc.setTextColor(100, 116, 139)
  doc.text(`Tahun : ${tahunThr}`, pageW - margin, 25.5, { align: 'right' })

  doc.setDrawColor(217, 119, 6)
  doc.setLineWidth(1)
  doc.line(margin, 35, pageW - margin, 35)

  const infoTop = 40.5
  const infoH = 27
  doc.setFillColor(255, 251, 235)
  doc.roundedRect(margin, infoTop, pageW - margin * 2, infoH, 3, 3, 'F')
  doc.setTextColor(30, 41, 59)
  doc.setFontSize(8.8)

  const cabangSlip =
    selectedBranch?.nama ||
    emp.employee_branches?.[0]?.branches?.nama ||
    '-'
  const rekeningSlip = emp.no_rekening
    ? String(emp.no_rekening).toUpperCase().startsWith('BCA')
      ? String(emp.no_rekening)
      : `BCA - ${emp.no_rekening}`
    : 'BCA -'

  const leftRows = [
    ['Nama', emp.nama || '-'],
    ['NIP', emp.nip || '-'],
    ['Jabatan', emp.jabatan || '-'],
    ['Cabang', cabangSlip],
  ]
  const rightRows = [
    ['No. Rekening', rekeningSlip],
    ['Jenis Pembayaran', 'Tunjangan Hari Raya'],
    ['Periode', `Tahun ${tahunThr}`],
  ]

  leftRows.forEach(([label, val], idx) => {
    const y = infoTop + 6.2 + idx * 5.6
    doc.text(label, margin + 5, y)
    doc.text(':', margin + 24, y)
    doc.text(String(val), margin + 27, y)
  })
  rightRows.forEach(([label, val], idx) => {
    const y = infoTop + 6.2 + idx * 5.6
    doc.text(label, pageW / 2 + 2, y)
    doc.text(':', pageW / 2 + 34, y)
    doc.text(String(val), pageW / 2 + 37, y)
  })

  const runAutoTable = typeof autoTable === 'function' ? autoTable : doc.autoTable
  runAutoTable(doc, {
    startY: 74,
    theme: 'grid',
    styles: {
      fontSize: 9,
      cellPadding: 3,
      lineColor: [229, 231, 235],
      textColor: [30, 41, 59],
    },
    headStyles: {
      fillColor: [254, 243, 199],
      textColor: [146, 64, 14],
      fontStyle: 'bold',
    },
    head: [['Komponen', 'Nominal']],
    body: [
      ['Tunjangan Hari Raya (THR)', fmtRp(nominalThr)],
      ...(pph21Thr > 0 ? [['Potongan PPh 21 THR', `- ${fmtRp(pph21Thr)}`]] : []),
    ],
    columnStyles: {
      1: { halign: 'right' },
    },
  })

  const bannerY = (doc.lastAutoTable?.finalY || 100) + 8
  const bannerW = pageW - margin * 2
  const bannerH = 20
  const bannerPng = buildTakeHomePayBannerPng(
    bannerW,
    bannerH,
    fmtRp(totalDiterima),
    terbilangRupiah(totalDiterima),
    'TOTAL THR DITERIMA',
    ['#b45309', '#d97706', '#f59e0b']
  )

  if (bannerPng) {
    doc.addImage(bannerPng, 'PNG', margin, bannerY, bannerW, bannerH)
  }

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(7.8)
  doc.setTextColor(100, 116, 139)
  doc.text(
    'Dokumen digital ini sah dan diterbitkan otomatis oleh sistem tanpa tanda tangan maupun cap basah; harap jaga kerahasiaan data.',
    pageW / 2,
    bannerY + bannerH + 7.5,
    { align: 'center', maxWidth: pageW - margin * 2 }
  )

  const safeName = sanitizeFilePart(emp.nama)
  doc.save(`Slip_THR_${safeName}_${tahunThr}.pdf`)
}