import { PrismaClient } from "@prisma/client";
import { hashPassword } from "../src/lib/security/crypto";
import { generateUuidV7 } from "../src/lib/security/uuid";

const prisma = new PrismaClient();

async function main() {
  const flat101Id = generateUuidV7();
  const flat204Id = generateUuidV7();
  const flat302Id = generateUuidV7();

  const flat101 = await prisma.flat.upsert({
    where: { buildingNo_flatNumber: { buildingNo: "1", flatNumber: "101" } },
    update: {},
    create: {
      id: flat101Id,
      buildingNo: "1",
      wing: "A",
      flatNumber: "101",
      floor: 1,
      areaSqFt: 650,
      ownerName: "Shri. Narayan Balaji Borude",
    },
  });

  const flat204 = await prisma.flat.upsert({
    where: { buildingNo_flatNumber: { buildingNo: "2", flatNumber: "204" } },
    update: {},
    create: {
      id: flat204Id,
      buildingNo: "2",
      wing: "B",
      flatNumber: "204",
      floor: 2,
      areaSqFt: 650,
      ownerName: "Shri. Sanjay Dnyaneshwar Dhumal",
    },
  });

  const flat302 = await prisma.flat.upsert({
    where: { buildingNo_flatNumber: { buildingNo: "3", flatNumber: "302" } },
    update: {},
    create: {
      id: flat302Id,
      buildingNo: "3",
      wing: "C",
      flatNumber: "302",
      floor: 3,
      areaSqFt: 650,
      ownerName: "Asha Deshmukh",
    },
  });

  const demoPasswordHash = await hashPassword("Ashiana@2026!Secure");

  const adminUser = await prisma.user.upsert({
    where: { email: "admin@ashianasociety.com" },
    update: {},
    create: {
      id: generateUuidV7(),
      email: "admin@ashianasociety.com",
      phoneNumber: "+919820000001",
      fullName: "Suhas Dhumal (Portal Admin)",
      role: "ADMIN",
      status: "ACTIVE",
      flatId: flat204.id,
      passwordHash: demoPasswordHash,
      mfaEnabled: true,
      mfaMethod: "EMAIL_OTP",
    },
  });

  await prisma.user.upsert({
    where: { email: "secretary@ashianasociety.com" },
    update: {},
    create: {
      id: generateUuidV7(),
      email: "secretary@ashianasociety.com",
      phoneNumber: "+919820000002",
      fullName: "Shri. Sanjay Dnyaneshwar Dhumal",
      role: "SECRETARY",
      status: "ACTIVE",
      flatId: flat204.id,
      passwordHash: demoPasswordHash,
      mfaEnabled: true,
      mfaMethod: "EMAIL_OTP",
    },
  });

  await prisma.user.upsert({
    where: { email: "treasurer@ashianasociety.com" },
    update: {},
    create: {
      id: generateUuidV7(),
      email: "treasurer@ashianasociety.com",
      phoneNumber: "+919820000003",
      fullName: "Shri. Haribhau Narayanrao Dhanukar",
      role: "TREASURER",
      status: "ACTIVE",
      flatId: flat101.id,
      passwordHash: demoPasswordHash,
      mfaEnabled: true,
      mfaMethod: "EMAIL_OTP",
    },
  });

  const residentUser = await prisma.user.upsert({
    where: { email: "resident302@ashianasociety.com" },
    update: {},
    create: {
      id: generateUuidV7(),
      email: "resident302@ashianasociety.com",
      phoneNumber: "+919820000302",
      fullName: "Asha Deshmukh",
      role: "RESIDENT",
      status: "ACTIVE",
      flatId: flat302.id,
      passwordHash: demoPasswordHash,
      mfaEnabled: false,
      mfaMethod: "EMAIL_OTP",
    },
  });

  await prisma.user.upsert({
    where: { email: "maingate@ashianasociety.com" },
    update: {},
    create: {
      id: generateUuidV7(),
      email: "maingate@ashianasociety.com",
      phoneNumber: "+919820000099",
      fullName: "Main Gate Security Terminal #1",
      role: "GATE_GUARD",
      status: "ACTIVE",
      flatId: null,
      passwordHash: demoPasswordHash,
      mfaEnabled: false,
      mfaMethod: "NONE",
    },
  });

  await prisma.notice.upsert({
    where: { slug: "triarch-pmc-appointment-letter" },
    update: {},
    create: {
      id: generateUuidV7(),
      title: "PMC Appointment Letter Issued to M/s. TriArch Design Studio (27 Nov 2026)",
      slug: "triarch-pmc-appointment-letter",
      summary:
        "Official Letter of Appointment (Ref. No. ASHIANA/PMC/006/2026-27) dated 27 Nov 2026 issued to M/s. TriArch Design Studio pursuant to the 2nd SGBM resolution.",
      contentSanitized:
        "<p>Pursuant to the unanimous resolution passed at the 2nd SGBM held on 22 Nov 2026, Ashiana CHS has formally issued the Letter of Appointment (Ref. No. ASHIANA/PMC/006/2026-27) dated 27 Nov 2026 to M/s. TriArch Design Studio (TriArch D.S) as Project Management Consultant (PMC).</p>",
      category: "REDEVELOPMENT",
      classification: "PUBLIC_CIRCULAR",
      publishedById: adminUser.id,
      isPinned: true,
    },
  });

  await prisma.notice.upsert({
    where: { slug: "2nd-sgbm-minutes-pmc-appointment" },
    update: {},
    create: {
      id: generateUuidV7(),
      title: "2nd SGBM Minutes — Unanimous Selection of TriArch DS as PMC",
      slug: "2nd-sgbm-minutes-pmc-appointment",
      summary:
        "Signed Minutes of the 2nd Special General Body Meeting held on 22 Nov 2026 (57 members present). TriArch DS (TriArch Design Studio) was unanimously appointed as PMC.",
      contentSanitized:
        "<p>In the 2nd SGBM held on Sunday, 22 Nov 2026 at Shri Siddhivinayak Mandir Hall, Sector 5, Airoli, all 57 members present unanimously passed Resolutions 1, 2, and 3 appointing TriArch DS (TriArch Design Studio) as PMC and authorizing the Managing Committee to execute the PMC Agreement and prepare redevelopment tender documents.</p>",
      category: "SGBM",
      classification: "PUBLIC_CIRCULAR",
      publishedById: adminUser.id,
      isPinned: true,
    },
  });

  await prisma.notice.upsert({
    where: { slug: "2nd-sgbm-pmc-selection-notice" },
    update: {},
    create: {
      id: generateUuidV7(),
      title: "2nd SGBM Notice — Selection & Appointment of PMC",
      slug: "2nd-sgbm-pmc-selection-notice",
      summary:
        "Special General Body Meeting scheduled at Shri Siddhivinayak Mandir Hall for comparative evaluation and selection of Project Management Consultant (TriArch D.S, Rajesh RC, Atul Patel).",
      contentSanitized:
        "<p>All members of Ashiana Co-Operative Housing Society Ltd. (Sector 5, Airoli) are informed that the 2nd SGBM documents and PMC Evaluation Comparative Chart are published on the portal under Section 79A MCS Act transparency norms.</p>",
      category: "SGBM",
      classification: "PUBLIC_CIRCULAR",
      publishedById: adminUser.id,
      isPinned: true,
    },
  });

  await prisma.notice.upsert({
    where: { slug: "gate-security-qr-compliance-circular" },
    update: {},
    create: {
      id: generateUuidV7(),
      title: "Mandatory QR Gate Pass & Visitor Verification Protocol",
      slug: "gate-security-qr-compliance-circular",
      summary:
        "All domestic helpers, contractors, and guests must present a time-limited HMAC-signed QR Gate Pass generated from the Resident Portal.",
      contentSanitized:
        "<p>To maintain zero-trust perimeter security across Buildings 1 to 4, residents are requested to issue digital QR Gate Passes prior to visitor arrival.</p>",
      category: "SECURITY",
      classification: "PUBLIC_CIRCULAR",
      publishedById: adminUser.id,
      isPinned: false,
    },
  });

  await prisma.maintenanceBill.upsert({
    where: { flatId_billingMonth: { flatId: flat302.id, billingMonth: "2026-11" } },
    update: {},
    create: {
      id: generateUuidV7(),
      billNumber: "BILL-2026-3021",
      flatId: flat302.id,
      billingMonth: "2026-11",
      baseCharge: 2200,
      sinkingFund: 450,
      waterCharge: 350,
      parkingCharge: 250,
      penalty: 0,
      totalAmount: 3250,
      status: "PENDING",
      dueDate: new Date("2026-12-10T23:59:59Z"),
    },
  });

  await prisma.feedbackTicket.upsert({
    where: { ticketCode: "ASH-2026-0412" },
    update: {},
    create: {
      id: generateUuidV7(),
      ticketCode: "ASH-2026-0412",
      flatId: flat302.id,
      authorId: residentUser.id,
      source: "WEB",
      category: "WATER_SUPPLY",
      urgency: "HIGH",
      description: "Overhead water tank valve near Bldg 3 Wing C requires gasket replacement to stop morning pressure drop.",
      status: "RESOLVED",
      whatsappSyncStatus: "SENT",
      isPublicToSociety: true,
      resolvedById: adminUser.id,
      resolvedAt: new Date(),
    },
  });

  console.log("Seeded Ashiana Society Zero-Trust database successfully.");
}

main()
  .catch((e) => {
    console.error("Seed error:", e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
