import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { ReportExportData } from '../types/api';
import { redPulseLogoBase64 } from '../assets/logoBase64';

const REPORT_TITLES: Record<ReportExportData['filters']['reportType'], string> = {
  SUMMARY: 'Overall Dashboard & Operations Summary Report',
  DONORS: 'Active Blood Donor Directory Report',
  DONATIONS: 'Verified Blood Donations Ledger Report',
  REQUESTS: 'Hospital Blood Requests & Fulfillment Report',
  INVENTORY: 'Blood Bank Inventory Status Report',
  APPOINTMENTS: 'Donor Scheduling & Appointments Report',
};

export function generateReportPDF(reportData: ReportExportData): void {
  const { generatedAt, generatedBy, filters, summary } = reportData;
  const reportTitle = REPORT_TITLES[filters.reportType] || REPORT_TITLES.SUMMARY;

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 14;

  // Top Brand Banner
  doc.setFillColor(220, 38, 38);
  doc.rect(0, 0, pageWidth, 5, 'F');

  // Official Logo
  try {
    doc.addImage(redPulseLogoBase64, 'PNG', margin, 8, 16, 16);
  } catch (err) {
    console.warn('Could not embed logo in PDF:', err);
  }

  // Brand Title & Slogan
  const titleLeft = margin + 18.5;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(17);
  doc.setTextColor(220, 38, 38);
  doc.text('RedPulse', titleLeft, 15);

  doc.setFontSize(8.5);
  doc.setTextColor(15, 23, 42);
  doc.text(reportTitle.toUpperCase(), titleLeft, 19.8);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  doc.text('Every Beat Saves a Life • Official Real-Time Database Audit Report', titleLeft, 24);

  // Filter Scope Metadata (Right-Aligned)
  const generatedStr = new Date(generatedAt).toLocaleString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
  const dateFilterText =
    filters.startDate || filters.endDate
      ? `${filters.startDate || 'Start'} to ${filters.endDate || 'Present'}`
      : 'All Dates';
  const groupText = filters.bloodGroup && filters.bloodGroup !== 'ALL' ? filters.bloodGroup : 'All Blood Groups';

  doc.setFontSize(7.5);
  doc.text(`Generated: ${generatedStr}`, pageWidth - margin, 14.5, { align: 'right' });
  doc.text(`Scope: ${dateFilterText} | ${groupText}`, pageWidth - margin, 19, { align: 'right' });
  doc.text(`Prepared By: ${generatedBy.name} (${generatedBy.role})`, pageWidth - margin, 23.5, { align: 'right' });

  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.5);
  doc.line(margin, 28, pageWidth - margin, 28);

  let yPos = 34;

  const drawSectionHeading = (label: string) => {
    if (yPos > pageHeight - 40) {
      doc.addPage();
      yPos = 18;
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(15, 23, 42);
    doc.text(label, margin, yPos);
    yPos += 3;
  };

  const getFinalY = (fallback: number) => ((doc as any).lastAutoTable?.finalY ?? fallback) + 8;

  // Section 1: Summary Metrics (always exact DB counts matching Dashboard)
  drawSectionHeading('Database Executive Summary');
  autoTable(doc, {
    startY: yPos,
    theme: 'grid',
    styles: { fontSize: 8.5, cellPadding: 2.3, textColor: [30, 41, 59] },
    headStyles: { fillColor: [220, 38, 38], textColor: [255, 255, 255], fontStyle: 'bold' },
    head: [['Metric', 'Current Live Value', 'Notes']],
    body: [
      ['Active Registered Donors', summary.totalDonors.toLocaleString(), `${summary.eligibleDonors} eligible · ${summary.availableDonors} currently available`],
      ['Completed Donations', summary.totalDonations.toLocaleString(), `${summary.totalDonatedUnits} verified unit(s) collected`],
      ['Blood Requests', summary.totalRequests.toLocaleString(), `${summary.urgentRequests} urgent · ${summary.pendingRequests} pending · ${summary.fulfilledRequests} fulfilled`],
      ['Available Blood Stock Units', summary.totalAvailableUnits.toLocaleString(), `${summary.totalReservedUnits} reserved unit(s)`],
      ['Appointments', `${summary.scheduledAppointments + summary.confirmedAppointments}`, `${summary.scheduledAppointments} scheduled · ${summary.confirmedAppointments} confirmed · ${summary.completedAppointments} completed`],
    ],
    columnStyles: {
      0: { fontStyle: 'bold', cellWidth: 55 },
      1: { halign: 'center', fontStyle: 'bold', cellWidth: 35 },
      2: { cellWidth: 'auto' },
    },
    margin: { left: margin, right: margin },
  });
  yPos = getFinalY(yPos + 40);

  const renderEmptyNotice = (entityName: string) => {
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(8.5);
    doc.setTextColor(100, 116, 139);
    doc.text(`No ${entityName} records matched the selected report filters.`, margin, yPos + 3);
    yPos += 10;
  };

  // Blood Group Distribution for SUMMARY
  if (filters.reportType === 'SUMMARY') {
    drawSectionHeading('Registered Donors by Blood Group');
    autoTable(doc, {
      startY: yPos,
      theme: 'striped',
      styles: { fontSize: 8, cellPadding: 2, textColor: [30, 41, 59] },
      headStyles: { fillColor: [37, 99, 235], textColor: [255, 255, 255], fontStyle: 'bold' },
      head: [['Blood Group', 'Active Donors', 'Share (%)']],
      body: reportData.donorsByBloodGroup.map((row) => [
        row.group,
        String(row.count),
        summary.totalDonors > 0 ? `${((row.count / summary.totalDonors) * 100).toFixed(1)}%` : '0.0%',
      ]),
      margin: { left: margin, right: margin },
    });
    yPos = getFinalY(yPos + 45);
  }

  // Donor Table
  if (filters.reportType === 'DONORS' || filters.reportType === 'SUMMARY') {
    drawSectionHeading(`Donor Records (${reportData.donors.length})`);
    if (reportData.donors.length === 0) {
      renderEmptyNotice('donor');
    } else {
      autoTable(doc, {
        startY: yPos,
        theme: 'striped',
        styles: { fontSize: 7.5, cellPadding: 1.9, textColor: [30, 41, 59] },
        headStyles: { fillColor: [220, 38, 38], textColor: [255, 255, 255], fontStyle: 'bold' },
        head: [['Name', 'Group', 'Phone', 'District / Thana', 'Donations', 'Status', 'Available']],
        body: reportData.donors.map((d) => [
          d.name,
          d.bloodGroup,
          d.phone,
          `${d.district}, ${d.thana}`,
          String(d.totalDonations),
          d.status,
          d.isAvailable ? 'Yes' : 'No',
        ]),
        margin: { left: margin, right: margin },
      });
      yPos = getFinalY(yPos + 40);
    }
  }

  // Donations Table
  if (filters.reportType === 'DONATIONS' || filters.reportType === 'SUMMARY') {
    drawSectionHeading(`Blood Donations Ledger (${reportData.donations.length})`);
    if (reportData.donations.length === 0) {
      renderEmptyNotice('donation');
    } else {
      autoTable(doc, {
        startY: yPos,
        theme: 'striped',
        styles: { fontSize: 7.5, cellPadding: 1.9, textColor: [30, 41, 59] },
        headStyles: { fillColor: [16, 185, 129], textColor: [255, 255, 255], fontStyle: 'bold' },
        head: [['Donor', 'Group', 'Units', 'Date', 'Collection Center', 'Status', 'Verified By']],
        body: reportData.donations.map((dn) => [
          dn.donorName,
          dn.bloodGroup,
          String(dn.units),
          dn.donationDate,
          dn.location,
          dn.status,
          dn.verifiedByName || 'Staff',
        ]),
        margin: { left: margin, right: margin },
      });
      yPos = getFinalY(yPos + 40);
    }
  }

  // Inventory Table
  if (filters.reportType === 'INVENTORY' || filters.reportType === 'SUMMARY') {
    drawSectionHeading(`Blood Inventory Status (${reportData.inventory.length})`);
    if (reportData.inventory.length === 0) {
      renderEmptyNotice('blood stock');
    } else {
      autoTable(doc, {
        startY: yPos,
        theme: 'striped',
        styles: { fontSize: 8, cellPadding: 2, textColor: [30, 41, 59] },
        headStyles: { fillColor: [15, 23, 42], textColor: [255, 255, 255], fontStyle: 'bold' },
        head: [['Blood Group', 'Available Units', 'Reserved Units', 'Stock Status', 'Last Updated']],
        body: reportData.inventory.map((item) => [
          item.bloodGroup,
          String(item.availableUnits),
          String(item.reservedUnits),
          item.status,
          item.lastUpdated,
        ]),
        margin: { left: margin, right: margin },
      });
      yPos = getFinalY(yPos + 40);
    }
  }

  // Blood Requests Table
  if (filters.reportType === 'REQUESTS' || filters.reportType === 'SUMMARY') {
    drawSectionHeading(`Blood Requests & Fulfillment (${reportData.requests.length})`);
    if (reportData.requests.length === 0) {
      renderEmptyNotice('blood request');
    } else {
      autoTable(doc, {
        startY: yPos,
        theme: 'striped',
        styles: { fontSize: 7.5, cellPadding: 1.9, textColor: [30, 41, 59] },
        headStyles: { fillColor: [79, 70, 229], textColor: [255, 255, 255], fontStyle: 'bold' },
        head: [['Patient', 'Hospital', 'Group', 'Units (Fulfilled/Req)', 'Status', 'Assigned Donor', 'Logged']],
        body: reportData.requests.map((r) => [
          r.patientName,
          r.hospital,
          r.bloodGroup,
          `${r.fulfilledUnits}/${r.units}`,
          r.urgency,
          r.assignedDonorName || 'Unassigned',
          r.createdAt,
        ]),
        margin: { left: margin, right: margin },
      });
      yPos = getFinalY(yPos + 40);
    }
  }

  // Appointments Table
  if (filters.reportType === 'APPOINTMENTS' || filters.reportType === 'SUMMARY') {
    drawSectionHeading(`Appointments Schedule (${reportData.appointments.length})`);
    if (reportData.appointments.length === 0) {
      renderEmptyNotice('appointment');
    } else {
      autoTable(doc, {
        startY: yPos,
        theme: 'striped',
        styles: { fontSize: 7.5, cellPadding: 1.9, textColor: [30, 41, 59] },
        headStyles: { fillColor: [217, 119, 6], textColor: [255, 255, 255], fontStyle: 'bold' },
        head: [['Donor', 'Group', 'Phone', 'Date & Time', 'Location', 'Status']],
        body: reportData.appointments.map((apt) => [
          apt.donorName,
          apt.bloodGroup,
          apt.donorPhone,
          `${apt.appointmentDate} ${apt.appointmentTime}`,
          apt.location,
          apt.status,
        ]),
        margin: { left: margin, right: margin },
      });
      yPos = getFinalY(yPos + 40);
    }
  }

  doc.setProperties({
    title: `RedPulse ${reportTitle}`,
    subject: 'RedPulse Real-Time Database Report',
    author: generatedBy.name,
    creator: 'RedPulse Management Portal',
  });

  // Page Footer Pagination
  const totalPages = doc.getNumberOfPages();
  const dateStamp = new Date().toISOString().slice(0, 10);
  for (let i = 1; i <= totalPages; i++) {
    doc.setPage(i);
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.4);
    doc.line(margin, pageHeight - 11, pageWidth - margin, pageHeight - 11);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(148, 163, 184);
    doc.text(
      'CONFIDENTIAL — RedPulse Blood Donor Management System (Every Beat Saves a Life)',
      margin,
      pageHeight - 6.5
    );
    doc.text(
      `Generated ${dateStamp} • Page ${i} of ${totalPages}`,
      pageWidth - margin,
      pageHeight - 6.5,
      { align: 'right' }
    );
  }

  doc.save(`RedPulse_${filters.reportType}_Report_${dateStamp}.pdf`);
}
