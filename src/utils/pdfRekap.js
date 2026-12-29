import jsPDF from 'jspdf'
import autoTable from 'jspdf-autotable'
import {
  ALFA_PENALTY_RP,
  buildHolidayMapForPdf,
  collectAutoAlfaDates,
  formatJamWib,
  formatNamaBulan,
  formatNamaBulanOnly,
  formatTanggalSlash,
  getEmployeeIdCandidates,
  getLeaveApprovalState,
  getLeaveEntryCategory,
  getLeaveEntryDates,
  getPdfDayCategory,
  parseTimeToSec,
  PDF_MARKER_THEME,
  PDF_STATUS_THEME,
  resolveOutFromSecForDate,
  sanitizeFilePart,
  toIsoDateOnly,
  toWibIsoDate,
} from './pdfShared'

export async function generateRekapBulananYtdPdf({
  sb,
  emp,
  selectedBranch,
  selectedMonth,
}) {
  const idCandidates = getEmployeeIdCandidates(emp)
  const [yearStr, endMonthStr] = selectedMonth.split('-')
  const endMonthNum = Number(endMonthStr)
  const lastDayEnd = new Date(Number(yearStr), endMonthNum, 0).getDate()
  const startDateYtd = `${yearStr}-01-01`
  const endDateYtd = `${yearStr}-${endMonthStr}-${String(lastDayEnd).padStart(2, '0')}`
  const todayWibIso = toWibIsoDate()

  const [
    { data: attData, error: attErr },
    { data: lvData, error: lvErr },
    { data: lvReqData },
    { data: setData },
    { data: outScheduleData },
    { data: holidayData },
  ] = await Promise.all([
    sb
      .from('attendance')
      .select('*')
      .in('employee_id', idCandidates)
      .gte('tanggal', startDateYtd)
      .lte('tanggal', endDateYtd)
      .order('tanggal', { ascending: true }),
    sb.from('leaves').select('*').in('employee_id', idCandidates),
    sb.from('leave_requests').select('*').in('employee_id', idCandidates),
    sb.from('settings').select('out_from').maybeSingle(),
    sb
      .from('out_schedules')
      .select('start_date, end_date, out_from')
      .order('start_date', { ascending: true }),
    sb.from('holidays').select('*').order('start_date', { ascending: true }),
  ])

  if (attErr || lvErr) {
    throw new Error(
      attErr?.message || lvErr?.message || 'Gagal mengambil data rekap bulanan.'
    )
  }

  const outFromSec = parseTimeToSec(setData?.out_from, 17 * 3600)
  const holidayMap = buildHolidayMapForPdf(
    holidayData || [],
    selectedBranch?.id || ''
  )
  const leaves = [...(lvData || []), ...(lvReqData || [])]

  const leaveByDate = new Map()
  for (const l of leaves) {
    const cat = getLeaveEntryCategory(l)
    const accState = getLeaveApprovalState(l)
    for (const dt of getLeaveEntryDates(l)) {
      if (dt >= startDateYtd && dt <= endDateYtd && !leaveByDate.has(dt)) {
        leaveByDate.set(dt, {
          ...l,
          _date: dt,
          _kategori: cat,
          _accState: accState,
        })
      }
    }
  }

  const totals = {
    terlambat: 0,
    warning: 0,
    pulangCepat: 0,
    alfa: 0,
    sakit: 0,
    ijinPerjadin: 0,
    cuti: 0,
    lupaPagi: 0,
    lupaSore: 0,
    lapanganPagi: 0,
    lapanganSore: 0,
  }

  const bodyRows = []

  for (let m = 1; m <= endMonthNum; m++) {
    const mStr = String(m).padStart(2, '0')
    const ym = `${yearStr}-${mStr}`
    const lastDay = new Date(Number(yearStr), m, 0).getDate()
    const mStart = `${ym}-01`
    const mEnd = `${ym}-${String(lastDay).padStart(2, '0')}`

    const attInMonth = (attData || []).filter((r) =>
      toIsoDateOnly(r.tanggal).startsWith(ym)
    )
    const coveredDates = new Set(attInMonth.map((r) => toIsoDateOnly(r.tanggal)))

    const monthRows = [...attInMonth]
    for (const [dt, lvEntry] of leaveByDate.entries()) {
      if (dt.startsWith(ym) && !coveredDates.has(dt)) {
        coveredDates.add(dt)
        monthRows.push({
          tanggal: dt,
          masuk_at: null,
          pulang_at: null,
          late_minutes: 0,
          status: '',
          early_out_status: '',
          _leaveEntry: lvEntry,
        })
      }
    }

    const autoAlfaDates = collectAutoAlfaDates({
      emp,
      startDate: mStart,
      endDate: mEnd,
      todayWibIso,
      holidayMap,
      coveredDatesSet: coveredDates,
    })

    let terlambat = 0
    let warning = 0
    let pulangCepat = 0
    let alfa = autoAlfaDates.length
    let sakit = 0
    let ijinPerjadin = 0
    let cuti = 0
    let lupaPagi = 0
    let lupaSore = 0
    let lapanganPagi = 0
    let lapanganSore = 0

    for (const r of monthRows) {
      const tgl = toIsoDateOnly(r.tanggal)
      const izinHariIni = r._leaveEntry || leaveByDate.get(tgl)
      const jenisIzin = String(izinHariIni?._kategori || '').trim().toLowerCase()
      const isSakit = jenisIzin === 'sakit'
      const isPerjadin =
        jenisIzin === 'perjalanan dinas' || jenisIzin === 'perjadin'
      const isCuti = jenisIzin === 'cuti'
      const isTidakMasukIzin = jenisIzin === 'tidak masuk'
      const adaIzin = isSakit || isPerjadin || isCuti

      const statusLower = String(r.status || '').trim().toLowerCase()
      const earlyStatusLower = String(r.early_out_status || '')
        .trim()
        .toLowerCase()

      const isFieldIn =
        !adaIzin &&
        !isTidakMasukIzin &&
        (statusLower === 'lapangan' ||
          statusLower === 'lapangan acc' ||
          Boolean(r.is_field_in) ||
          Boolean(r.field_in))
      const isFieldOut =
        !adaIzin &&
        !isTidakMasukIzin &&
        (earlyStatusLower === 'lapangan' ||
          earlyStatusLower === 'lapangan acc' ||
          Boolean(r.is_field_out) ||
          Boolean(r.field_out))

      const isWarning = !isFieldIn && statusLower === 'warning'
      const isTerlambat =
        !isFieldIn &&
        !isWarning &&
        ((r.late_minutes || 0) > 0 ||
          statusLower === 'terlambat' ||
          statusLower === 'terlambat acc')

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
      const isEarlyOut =
        !adaIzin &&
        !isTidakMasukIzin &&
        !isFieldOut &&
        ((jamPulangDetik !== null && jamPulangDetik < rowOutFromSec) ||
          earlyStatusLower === 'pulang cepat' ||
          earlyStatusLower === 'pulang cepat acc')

      const tidakAbsenPagi = !r.masuk_at && !adaIzin && !isTidakMasukIzin
      const tidakAbsenSore =
        Boolean(r.masuk_at) && !r.pulang_at && !adaIzin && !isTidakMasukIzin
      const isAlfaRow = (!r.masuk_at && !r.pulang_at && !adaIzin) || isTidakMasukIzin

      if (isSakit) sakit += 1
      if (isPerjadin) ijinPerjadin += 1
      if (isCuti) cuti += 1
      if (isAlfaRow) alfa += 1
      if (isTerlambat) terlambat += 1
      if (isWarning) warning += 1
      if (isEarlyOut) pulangCepat += 1
      if (tidakAbsenPagi) lupaPagi += 1
      if (tidakAbsenSore) lupaSore += 1
      if (isFieldIn) lapanganPagi += 1
      if (isFieldOut) lapanganSore += 1
    }

    totals.terlambat += terlambat
    totals.warning += warning
    totals.pulangCepat += pulangCepat
    totals.alfa += alfa
    totals.sakit += sakit
    totals.ijinPerjadin += ijinPerjadin
    totals.cuti += cuti
    totals.lupaPagi += lupaPagi
    totals.lupaSore += lupaSore
    totals.lapanganPagi += lapanganPagi
    totals.lapanganSore += lapanganSore

    const fmtCell = (n) => (n > 0 ? String(n) : '')
    bodyRows.push([
      formatNamaBulanOnly(ym),
      fmtCell(terlambat),
      fmtCell(warning),
      fmtCell(pulangCepat),
      fmtCell(alfa),
      fmtCell(sakit),
      fmtCell(ijinPerjadin),
      fmtCell(cuti),
      fmtCell(lupaPagi),
      fmtCell(lupaSore),
      fmtCell(lapanganPagi),
      fmtCell(lapanganSore),
    ])
  }

  bodyRows.push([
    'TOTAL YTD',
    String(totals.terlambat),
    String(totals.warning),
    String(totals.pulangCepat),
    String(totals.alfa),
    String(totals.sakit),
    String(totals.ijinPerjadin),
    String(totals.cuti),
    String(totals.lupaPagi),
    String(totals.lupaSore),
    String(totals.lapanganPagi),
    String(totals.lapanganSore),
  ])

  const rangeText =
    endMonthNum === 1
      ? `Januari ${yearStr}`
      : `Januari – ${formatNamaBulan(selectedMonth)} (YTD)`

  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' })
  doc.setFontSize(12.5)
  doc.setFont('helvetica', 'bold')
  doc.text('REKAP BULANAN ABSENSI KARYAWAN (YTD)', 14, 12)

  doc.setFontSize(9.5)
  doc.setFont('helvetica', 'normal')
  doc.text('Nama', 14, 18)
  doc.text(':', 34, 18)
  doc.text(String(emp.nama || '-'), 37, 18)

  doc.text('NIP', 14, 22.5)
  doc.text(':', 34, 22.5)
  doc.text(String(emp.nip || '-'), 37, 22.5)

  doc.text('Cabang', 14, 27)
  doc.text(':', 34, 27)
  doc.text(String(selectedBranch?.nama || '-'), 37, 27)

  doc.text('Periode', 145, 18)
  doc.text(':', 165, 18)
  doc.text(rangeText, 168, 18)

  const runAutoTable = typeof autoTable === 'function' ? autoTable : doc.autoTable
  runAutoTable(doc, {
    startY: 34,
    theme: 'grid',
    styles: {
      fontSize: 8.2,
      cellPadding: 2.0,
      lineColor: [203, 213, 225],
      lineWidth: 0.15,
      textColor: [30, 41, 59],
      halign: 'center',
    },
    headStyles: {
      fillColor: [224, 242, 254],
      textColor: [12, 74, 110],
      fontStyle: 'bold',
      valign: 'middle',
    },
    head: [
      [
        { content: 'Bulan', rowSpan: 2 },
        { content: 'Terlambat*', rowSpan: 2 },
        { content: 'Warning*', rowSpan: 2 },
        { content: 'Pulang Cepat', rowSpan: 2 },
        { content: 'Alfa / Tdk Masuk', rowSpan: 2 },
        { content: 'Sakit', rowSpan: 2 },
        { content: 'Ijin / Perjadin', rowSpan: 2 },
        { content: 'Cuti', rowSpan: 2 },
        { content: 'Lupa Absen', colSpan: 2 },
        { content: 'Lapangan', colSpan: 2 },
      ],
      ['Pagi', 'Sore', 'Pagi', 'Sore'],
    ],
    body: bodyRows,
    columnStyles: {
      0: { halign: 'left', cellWidth: 32 },
    },
    didParseCell(data) {
      if (data.section === 'body' && data.row.index === bodyRows.length - 1) {
        data.cell.styles.fontStyle = 'bold'
        data.cell.styles.fillColor = [241, 245, 249]
      }
    },
  })

  const finalY = (doc.lastAutoTable?.finalY || 100) + 6
  doc.setFontSize(7.5)
  doc.setTextColor(100, 116, 139)
  doc.text(
    '*Catatan: Seluruh frekuensi kejadian digabung (ACC / Tolak / Pending). Warning dipisah dari Terlambat.',
    14,
    finalY
  )

  const safeName = sanitizeFilePart(emp.nama)
  doc.save(`Rekap_YTD_${safeName}_${selectedMonth}.pdf`)
}

export async function generateRekapHarianPdf({
  sb,
  emp,
  selectedBranch,
  selectedMonth,
}) {
  const idCandidates = getEmployeeIdCandidates(emp)
  const [yearStr, monthStr] = selectedMonth.split('-')
  const lastDay = new Date(Number(yearStr), Number(monthStr), 0).getDate()
  const startDate = `${selectedMonth}-01`
  const endDate = `${selectedMonth}-${String(lastDay).padStart(2, '0')}`

  const [
    { data: attData, error: attErr },
    { data: lvData, error: lvErr },
    { data: lvReqData },
    { data: setData },
    { data: outScheduleData },
    { data: holidayData },
  ] = await Promise.all([
    sb
      .from('attendance')
      .select('*, branches(nama)')
      .in('employee_id', idCandidates)
      .gte('tanggal', startDate)
      .lte('tanggal', endDate)
      .order('tanggal', { ascending: true })
      .order('masuk_at', { ascending: true }),
    sb.from('leaves').select('*').in('employee_id', idCandidates),
    sb.from('leave_requests').select('*').in('employee_id', idCandidates),
    sb.from('settings').select('out_from').maybeSingle(),
    sb
      .from('out_schedules')
      .select('start_date, end_date, out_from')
      .order('start_date', { ascending: true }),
    sb.from('holidays').select('*').order('start_date', { ascending: true }),
  ])

  if (attErr || lvErr) {
    throw new Error(
      attErr?.message || lvErr?.message || 'Gagal mengambil data rekap harian.'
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

  const existingDates = new Set(
    (attData || []).map((r) => toIsoDateOnly(r.tanggal))
  )
  const defaultBranchName = selectedBranch?.nama || '-'

  const syntheticLeaveRows = []
  for (const [dt] of leaveByDate.entries()) {
    if (dt.startsWith(selectedMonth) && !existingDates.has(dt)) {
      existingDates.add(dt)
      syntheticLeaveRows.push({
        id: `leave-${dt}`,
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
        branches: { nama: defaultBranchName },
      })
    }
  }

  const holidayMap = buildHolidayMapForPdf(
    holidayData || [],
    selectedBranch?.id || ''
  )
  const alfaDatesPdf = collectAutoAlfaDates({
    emp,
    startDate,
    endDate,
    todayWibIso: toWibIsoDate(),
    holidayMap,
    coveredDatesSet: existingDates,
  })

  const syntheticAlfaRows = alfaDatesPdf.map((dt) => {
    existingDates.add(dt)
    return {
      id: `alfa-${dt}`,
      tanggal: dt,
      masuk_at: null,
      pulang_at: null,
      late_minutes: 0,
      status: 'Alfa',
      approval_status: '',
      early_out_status: '',
      early_out_approval: '',
      no_in_status: '',
      no_in_approval: '',
      no_out_status: '',
      no_out_approval: '',
      field_in_approval: '',
      field_out_approval: '',
      branches: { nama: defaultBranchName },
      _isAlfaGap: true,
    }
  })

  const merged = [
    ...(attData || []),
    ...syntheticLeaveRows,
    ...syntheticAlfaRows,
  ].sort((a, b) => {
    const tglA = toIsoDateOnly(a.tanggal)
    const tglB = toIsoDateOnly(b.tanggal)
    if (tglA !== tglB) return tglA.localeCompare(tglB)
    return String(a.masuk_at || '').localeCompare(String(b.masuk_at || ''))
  })

  const datesWithRows = new Set(merged.map((r) => toIsoDateOnly(r.tanggal)))

  const displayItems = merged.map((r) => ({ type: 'row', row: r }))
  for (let d = 1; d <= lastDay; d++) {
    const isoDate = `${yearStr}-${monthStr}-${String(d).padStart(2, '0')}`
    if (datesWithRows.has(isoDate)) continue
    const cat = getPdfDayCategory(isoDate, holidayMap)
    if (cat.type === 'weekend' || cat.type === 'holiday') {
      displayItems.push({
        type: 'marker',
        isoDate,
        kind: cat.kind,
        label: `${formatTanggalSlash(isoDate)} — ${cat.label}`,
      })
    }
  }
  displayItems.sort((a, b) => {
    const da = a.type === 'marker' ? a.isoDate : toIsoDateOnly(a.row.tanggal)
    const db = b.type === 'marker' ? b.isoDate : toIsoDateOnly(b.row.tanggal)
    return da.localeCompare(db)
  })

  if (displayItems.length === 0) {
    throw new Error(
      `Tidak ada data absensi pada bulan ${formatNamaBulan(selectedMonth)}.`
    )
  }

  let totalSakit = 0
  let totalPerjadin = 0
  let totalIjinTidakMasuk = 0
  let totalCuti = 0
  let totalCutiTerpakai = 0
  let totalPotTerlambat = 0
  let totalPotPulangCepat = 0
  let totalPotTidakMasuk = 0
  let totalPotTidakAbsenPagi = 0
  let totalPotTidakAbsenSore = 0
  let totalPotLapanganPagi = 0
  let totalPotLapanganSore = 0

  const markerRowMeta = new Map()

  const bodyRows = displayItems.map((item, idx) => {
    if (item.type === 'marker') {
      markerRowMeta.set(idx, item.kind)
      return [
        {
          content: item.label,
          colSpan: 17,
          styles: { halign: 'center', fontStyle: 'bold' },
        },
      ]
    }

    const r = item.row
    const tgl = toIsoDateOnly(r.tanggal)

    if (r._isAlfaGap) {
      totalIjinTidakMasuk += 1
      totalPotTidakMasuk += ALFA_PENALTY_RP
      return [
        formatTanggalSlash(r.tanggal),
        r.branches?.nama || defaultBranchName,
        '-',
        'Alfa',
        '-',
        '',
        '',
        '',
        '1',
        '',
        '',
        '',
        ALFA_PENALTY_RP.toLocaleString('id-ID'),
        '',
        '',
        '',
        '',
      ]
    }

    const izinHariIni = leaveByDate.get(tgl)

    const jenisIzin = String(izinHariIni?._kategori || '').trim().toLowerCase()
    const isSakit = jenisIzin === 'sakit'
    const isPerjadin =
      jenisIzin === 'perjalanan dinas' || jenisIzin === 'perjadin'
    const isCuti = jenisIzin === 'cuti'
    const isTidakMasukIzin = jenisIzin === 'tidak masuk'
    const adaIzin = isSakit || isPerjadin || isCuti
    const adaIjinSemua = adaIzin || isTidakMasukIzin
    const leaveAccState =
      izinHariIni?._accState || getLeaveApprovalState(izinHariIni)
    const isApprovedLeave = adaIjinSemua && leaveAccState === 'ACC'
    const isRejectedLeave = adaIjinSemua && leaveAccState === 'TOLAK'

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
    const isUnapprovedLate = isLateRecord && !isApprovedLate

    const isLupaAbsenPagi =
      !adaIzin &&
      !isTidakMasukIzin &&
      !r.masuk_at &&
      (Boolean(r.pulang_at) || statusLower === 'lupa absen')

    const tidakAbsenPagi = !r.masuk_at && !adaIzin && !isTidakMasukIzin
    const tidakAbsenSore =
      Boolean(r.masuk_at) && !r.pulang_at && !adaIzin && !isTidakMasukIzin
    const tidakMasuk = (!r.masuk_at && !r.pulang_at && !adaIzin) || isTidakMasukIzin

    const noInStatusLower = String(r.no_in_status || '').trim().toLowerCase()
    const noInApprovalLower = String(r.no_in_approval || '').trim().toLowerCase()
    const isNoInRecord =
      tidakAbsenPagi ||
      noInStatusLower === 'tidak absen pagi' ||
      noInStatusLower === 'tidak absen pagi acc'
    const isApprovedNoIn =
      isNoInRecord &&
      (noInApprovalLower === 'disetujui' ||
        noInStatusLower === 'tidak absen pagi acc')
    const isUnapprovedNoIn = tidakAbsenPagi && !isApprovedNoIn

    const noOutStatusLower = String(r.no_out_status || '').trim().toLowerCase()
    const noOutApprovalLower = String(r.no_out_approval || '').trim().toLowerCase()
    const isNoOutRecord =
      tidakAbsenSore ||
      noOutStatusLower === 'tidak absen sore' ||
      noOutStatusLower === 'tidak absen sore acc'
    const isApprovedNoOut =
      isNoOutRecord &&
      (noOutApprovalLower === 'disetujui' ||
        noOutStatusLower === 'tidak absen sore acc')
    const isUnapprovedNoOut = tidakAbsenSore && !isApprovedNoOut

    let statusMasuk = ''
    if (r.masuk_at) {
      if (isFieldIn) statusMasuk = isApprovedFieldIn ? 'Lapangan ACC' : 'Lapangan'
      else if (isApprovedLate) statusMasuk = 'Terlambat ACC'
      else if (isUnapprovedLate) statusMasuk = 'Terlambat'
      else if (statusLower === 'warning') statusMasuk = 'Warning'
    } else if (isLupaAbsenPagi) {
      statusMasuk = 'Lupa Absen'
    }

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
    const isUnapprovedEarlyOut = isEarlyOutRecord && !isApprovedEarlyOut

    const statusPulang = tidakAbsenSore
      ? 'Tidak absen'
      : isFieldOut
        ? isApprovedFieldOut
          ? 'Lapangan ACC'
          : 'Lapangan'
        : isEarlyOutRecord
          ? isApprovedEarlyOut
            ? 'Pulang Cepat ACC'
            : 'Pulang cepat'
          : ''

    const potTerlambat = isUnapprovedLate ? 10000 : 0
    const potPulangCepat = isUnapprovedEarlyOut ? 10000 : 0
    const potTidakMasuk = adaIjinSemua
      ? isApprovedLeave
        ? 0
        : ALFA_PENALTY_RP
      : tidakMasuk
        ? ALFA_PENALTY_RP
        : 0
    const potTidakAbsenPagi = isUnapprovedNoIn ? 5000 : 0
    const potTidakAbsenSore = isUnapprovedNoOut ? 5000 : 0
    const potLapanganPagi = isFieldIn && !isApprovedFieldIn ? 5000 : 0
    const potLapanganSore = isFieldOut && !isApprovedFieldOut ? 5000 : 0

    if (isSakit) totalSakit += 1
    if (isPerjadin) totalPerjadin += 1
    if (isTidakMasukIzin) totalIjinTidakMasuk += 1
    if (isCuti) {
      totalCuti += 1
      if (!isRejectedLeave) totalCutiTerpakai += 1
    }
    totalPotTerlambat += potTerlambat
    totalPotPulangCepat += potPulangCepat
    totalPotTidakMasuk += potTidakMasuk
    totalPotTidakAbsenPagi += potTidakAbsenPagi
    totalPotTidakAbsenSore += potTidakAbsenSore
    totalPotLapanganPagi += potLapanganPagi
    totalPotLapanganSore += potLapanganSore

    return [
      formatTanggalSlash(r.tanggal),
      r.branches?.nama || defaultBranchName,
      formatJamWib(r.masuk_at),
      statusMasuk,
      formatJamWib(r.pulang_at),
      statusPulang,
      isSakit ? '1' : '',
      isPerjadin ? '1' : '',
      isTidakMasukIzin ? '1' : '',
      isCuti ? '1' : '',
      potTerlambat ? potTerlambat.toLocaleString('id-ID') : '',
      potPulangCepat ? potPulangCepat.toLocaleString('id-ID') : '',
      potTidakMasuk ? potTidakMasuk.toLocaleString('id-ID') : '',
      potTidakAbsenPagi ? potTidakAbsenPagi.toLocaleString('id-ID') : '',
      potTidakAbsenSore ? potTidakAbsenSore.toLocaleString('id-ID') : '',
      potLapanganPagi ? potLapanganPagi.toLocaleString('id-ID') : '',
      potLapanganSore ? potLapanganSore.toLocaleString('id-ID') : '',
    ]
  })

  const totalKeseluruhanPotongan =
    totalPotTerlambat +
    totalPotPulangCepat +
    totalPotTidakMasuk +
    totalPotTidakAbsenPagi +
    totalPotTidakAbsenSore +
    totalPotLapanganPagi +
    totalPotLapanganSore

  const baseSisaCuti = Number(emp.sisa_cuti)
  const sisaCutiPdf = Number.isNaN(baseSisaCuti)
    ? '-'
    : String(Math.max(0, baseSisaCuti - totalCutiTerpakai))

  const cabangHeader =
    selectedBranch?.nama ||
    merged.find((r) => r.branches?.nama)?.branches?.nama ||
    '-'

  bodyRows.push([
    'TOTAL',
    '',
    '',
    '',
    '',
    '',
    totalSakit ? String(totalSakit) : '0',
    totalPerjadin ? String(totalPerjadin) : '0',
    totalIjinTidakMasuk ? String(totalIjinTidakMasuk) : '0',
    totalCuti ? String(totalCuti) : '0',
    totalPotTerlambat ? totalPotTerlambat.toLocaleString('id-ID') : '0',
    totalPotPulangCepat ? totalPotPulangCepat.toLocaleString('id-ID') : '0',
    totalPotTidakMasuk ? totalPotTidakMasuk.toLocaleString('id-ID') : '0',
    totalPotTidakAbsenPagi ? totalPotTidakAbsenPagi.toLocaleString('id-ID') : '0',
    totalPotTidakAbsenSore ? totalPotTidakAbsenSore.toLocaleString('id-ID') : '0',
    totalPotLapanganPagi ? totalPotLapanganPagi.toLocaleString('id-ID') : '0',
    totalPotLapanganSore ? totalPotLapanganSore.toLocaleString('id-ID') : '0',
  ])

  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' })
  doc.setFontSize(12.5)
  doc.setFont('helvetica', 'bold')
  doc.text('REKAP HARIAN ABSENSI KARYAWAN', 14, 12)

  doc.setFontSize(9.5)
  doc.setFont('helvetica', 'normal')

  const leftItems = [
    { label: 'Nama', value: emp.nama || '-', y: 18 },
    { label: 'NIP', value: emp.nip || '-', y: 22.5 },
    { label: 'Cabang', value: cabangHeader, y: 27 },
  ]
  leftItems.forEach((item) => {
    doc.text(item.label, 14, item.y)
    doc.text(':', 34, item.y)
    doc.text(String(item.value), 37, item.y)
  })

  const rightItems = [
    { label: 'Periode', value: formatNamaBulan(selectedMonth), y: 18 },
    { label: 'Sisa Cuti', value: sisaCutiPdf, y: 22.5 },
    {
      label: 'Total Potongan',
      value: `Rp ${totalKeseluruhanPotongan.toLocaleString('id-ID')}`,
      y: 27,
    },
  ]
  rightItems.forEach((item) => {
    doc.text(item.label, 145, item.y)
    doc.text(':', 175, item.y)
    doc.text(String(item.value), 178, item.y)
  })

  const runAutoTable = typeof autoTable === 'function' ? autoTable : doc.autoTable
  runAutoTable(doc, {
    startY: 36,
    theme: 'grid',
    styles: {
      fontSize: 7.5,
      cellPadding: 1.6,
      lineColor: [203, 213, 225],
      lineWidth: 0.12,
      textColor: [30, 41, 59],
    },
    headStyles: {
      fillColor: [241, 245, 249],
      textColor: [15, 23, 42],
      fontStyle: 'bold',
      halign: 'center',
      valign: 'middle',
    },
    head: [
      [
        { content: 'Tanggal', rowSpan: 2 },
        { content: 'Cabang', rowSpan: 2 },
        { content: 'Masuk', colSpan: 2 },
        { content: 'Pulang', colSpan: 2 },
        { content: 'Ijin', colSpan: 4 },
        { content: 'Potongan (Rp)', colSpan: 7 },
      ],
      [
        'Jam',
        'Status',
        'Jam',
        'Status',
        'Sakit',
        'Perjadin',
        'Tidak Masuk',
        'Cuti',
        'Terlambat',
        'Pulang Cepat',
        'Tidak Masuk',
        'Tdk Absen Pagi',
        'Tdk Absen Sore',
        'Lapangan Pagi',
        'Lapangan Sore',
      ],
    ],
    body: bodyRows,
    columnStyles: {
      0: { halign: 'center', cellWidth: 20 },
      2: { halign: 'center' },
      3: { halign: 'center' },
      4: { halign: 'center' },
      5: { halign: 'center' },
      6: { halign: 'center' },
      7: { halign: 'center' },
      8: { halign: 'center' },
      9: { halign: 'center' },
      10: { halign: 'right' },
      11: { halign: 'right' },
      12: { halign: 'right' },
      13: { halign: 'right' },
      14: { halign: 'right' },
      15: { halign: 'right' },
      16: { halign: 'right' },
    },
    didParseCell(data) {
      if (data.section !== 'body') return
      const rowIdx = data.row.index
      const isTotalRow = rowIdx === bodyRows.length - 1
      if (isTotalRow) {
        data.cell.styles.fontStyle = 'bold'
        data.cell.styles.fillColor = [241, 245, 249]
        return
      }

      const markerKind = markerRowMeta.get(rowIdx)
      if (markerKind) {
        const theme = PDF_MARKER_THEME[markerKind] || PDF_MARKER_THEME.holiday
        data.cell.styles.fillColor = theme.fill
        data.cell.styles.textColor = theme.text
        data.cell.styles.fontStyle = 'bold'
        return
      }

      if (data.column.index === 3 || data.column.index === 5) {
        const val = String(data.cell.raw || '').trim().toLowerCase()
        let t = null
        if (val === 'warning') t = PDF_STATUS_THEME.warning
        else if (val === 'terlambat') t = PDF_STATUS_THEME.late
        else if (val === 'alfa' || val === 'alfa (auto)') t = PDF_STATUS_THEME.alfa
        else if (val === 'lupa absen') t = PDF_STATUS_THEME.forgot
        else if (val === 'pulang cepat') t = PDF_STATUS_THEME.early
        else if (val === 'tidak absen') t = PDF_STATUS_THEME.missing
        else if (val === 'lapangan') t = PDF_STATUS_THEME.field
        else if (
          val === 'terlambat acc' ||
          val === 'pulang cepat acc' ||
          val === 'lapangan acc'
        ) {
          t = PDF_STATUS_THEME.acc
        }
        if (t) {
          data.cell.styles.fillColor = t.fill
          data.cell.styles.textColor = t.text
          data.cell.styles.fontStyle = 'bold'
        }
      }
    },
  })

  const safeName = sanitizeFilePart(emp.nama)
  doc.save(`Rekap_Harian_${safeName}_${selectedMonth}.pdf`)
}