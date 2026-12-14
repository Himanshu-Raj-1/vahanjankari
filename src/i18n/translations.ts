export type Language = 'en' | 'hi';

export interface Translations {
  brandName: string;
  nav: {
    home: string;
    vehicleCheck: string;
    dlCheck: string;
    dashboard: string;
    admin: string;
    signIn: string;
    signOut: string;
  };
  common: {
    demoBanner: string;
    productionBanner: string;
    loading: string;
    search: string;
    tryAgain: string;
    copy: string;
    copied: string;
    downloadPdf: string;
    viewReport: string;
    thirdPartyNoticeTitle: string;
    thirdPartyNoticeBody: string;
  };
  home: {
    heroKicker: string;
    heroTitle: string;
    heroSubtitle: string;
    primaryCta: string;
    secondaryCta: string;
    servicesHeading: string;
    servicesSubheading: string;
    vehicleCardTitle: string;
    vehicleCardDesc: string;
    vehicleCardCta: string;
    dlCardTitle: string;
    dlCardDesc: string;
    dlCardCta: string;
    freePreviewHeading: string;
    freePreviewBody: string;
    freePreviewPoints: string[];
    pricingHeading: string;
    pricingSubheading: string;
    freeTierTitle: string;
    freeTierAudience: string;
    fullTierTitle: string;
    fullTierAudience: string;
    howItWorksHeading: string;
    steps: Array<{ num: string; title: string; desc: string }>;
    faqHeading: string;
    faqs: Array<{ q: string; a: string }>;
    contactHeading: string;
    contactSubtitle: string;
  };
  vehicle: {
    title: string;
    subtitle: string;
    inputLabel: string;
    placeholder: string;
    button: string;
    previewTitle: string;
    lockedHeading: string;
    unlockCta: string;
    demoHelper: string;
  };
  dl: {
    title: string;
    subtitle: string;
    dlLabel: string;
    dlPlaceholder: string;
    dobLabel: string;
    button: string;
    previewTitle: string;
    lockedHeading: string;
    unlockCta: string;
    demoHelper: string;
  };
  payment: {
    title: string;
    subtitle: string;
    orderSummary: string;
    scanHeading: string;
    exactAmountLabel: string;
    upiIdLabel: string;
    utrLabel: string;
    utrPlaceholder: string;
    screenshotLabel: string;
    submitBtn: string;
    verificationWarning: string;
    pendingTitle: string;
    pendingDesc: string;
    approvedTitle: string;
    approvedDesc: string;
    rejectedTitle: string;
  };
  dashboard: {
    title: string;
    subtitle: string;
    tabs: {
      orders: string;
      reports: string;
      payments: string;
      history: string;
      profile: string;
      support: string;
    };
  };
  auth: {
    title: string;
    subtitle: string;
    googleBtn: string;
  };
}

export const TRANSLATIONS: Record<Language, Translations> = {
  en: {
    brandName: 'VahanJankari',
    nav: {
      home: 'Home',
      vehicleCheck: 'RC Download',
      dlCheck: 'DL Download',
      dashboard: 'Dashboard',
      admin: 'Admin',
      signIn: 'Sign In / Sign Up',
      signOut: 'Sign Out',
    },
    common: {
      demoBanner:
        'Sandbox Demo Mode — Documented sample test numbers are enabled for safe end-to-end testing. No real citizen records are fabricated.',
      productionBanner: '',
      loading: 'Checking verification records...',
      search: 'Check Now',
      tryAgain: 'Try Another Search',
      copy: 'Copy',
      copied: 'Copied',
      downloadPdf: 'Download PDF Report',
      viewReport: 'View Full Report',
      thirdPartyNoticeTitle: 'Independent Private Information Service',
      thirdPartyNoticeBody:
        'vahanjankari is a private information service. We are not affiliated with, endorsed by, or connected to MoRTH, Parivahan, any RTO or any government body. Data is sourced from authorised third-party providers.',
    },
    home: {
      heroKicker: 'Indian Mobility Verification Desk · English & हिंदी',
      heroTitle: 'Verify Indian RC & DL Records and Download Complete PDF Reports',
      heroSubtitle:
        'View an instant free masked preview before you pay. Unlock complete compliance dates, validity details, and a clean PDF summary for ₹40 via verified UPI payment.',
      primaryCta: 'RC Download',
      secondaryCta: 'DL Download',
      servicesHeading: 'Two Focused Verification & Download Services',
      servicesSubheading:
        'Enter a registration number or driving licence details to confirm key status fields instantly with zero mandatory sign-up required for previews.',
      vehicleCardTitle: 'RC Download & Vehicle Verification',
      vehicleCardDesc:
        'Verify registration status, maker & model, fuel class, registering RTO, insurance validity, PUC status, fitness date, and road tax details before downloading your RC PDF report.',
      vehicleCardCta: 'Open RC Download',
      dlCardTitle: 'DL Download & Licence Verification',
      dlCardDesc:
        'Verify licence active status, issuing RTO office, authorized vehicle classes (MCWG, LMV, TRANS), and validity periods before downloading your DL PDF report.',
      dlCardCta: 'Open DL Download',
      freePreviewHeading: 'What You See in the Free Preview',
      freePreviewBody:
        'Before spending a single rupee, confirm that the record exists and matches the vehicle or licence you intend to inspect. Sensitive personal fields stay masked until full report verification.',
      freePreviewPoints: [
        'Instant match confirmation across standard RTO and Bharat Series (BH) numbers',
        'Visible vehicle make, model, fuel type, vehicle class, and registering RTO',
        'Masked owner identity and masked chassis identifiers for privacy protection',
        'Zero login required to run your initial free preview check',
      ],
      pricingHeading: 'Transparent Pay-Per-Report Pricing',
      pricingSubheading: 'No recurring subscriptions or hidden fees. Pay only when you need a complete downloadable PDF dossier.',
      freeTierTitle: 'Free Masked Preview',
      freeTierAudience: 'For quick RC or DL confirmation',
      fullTierTitle: 'Complete Verified PDF Report',
      fullTierAudience: 'For buyers, fleet checks, and compliance verification',
      howItWorksHeading: 'How Vehicle Verification & Secure Payment Works',
      steps: [
        {
          num: '01.',
          title: 'Search & Inspect Free Preview',
          desc: 'Enter the Indian vehicle registration number or DL number with date of birth (where required) to check record availability and view the free preview.',
        },
        {
          num: '02.',
          title: 'Sign In & Generate Unique Order',
          desc: 'Sign in using your Email & Password or Google account to generate a unique and trackable Order ID.',
        },
        {
          num: '03.',
          title: 'Pay Securely via Cashfree',
          desc: 'Pay the applicable amount securely through Cashfree using UPI, QR Code, or other available payment methods. Your payment is verified automatically.',
        },
        {
          num: '04.',
          title: 'Automatic Verification & PDF Download',
          desc: 'Once your payment is successfully confirmed by Cashfree, your order is updated automatically and the complete PDF report becomes available in your dashboard for download.',
        },
      ],
      faqHeading: 'Frequently Asked Questions',
      faqs: [
        {
          q: 'Is VahanJankari an official government portal?',
          a: 'No. VahanJankari is an independent third-party information portal. All downloadable PDF reports clearly state that they are third-party informational summaries and not official government-issued documents.',
        },
        {
          q: 'Why is my report marked "Payment Pending" after I submit my UTR?',
          a: 'To prevent fraud and unverified claims, we do not treat a typed UTR or screenshot as automatic proof of payment. Our admin desk matches your UTR against the UPI account statement before unlocking your full report.',
        },
        {
          q: 'Which vehicle number formats are supported?',
          a: 'Standard Indian state RTO formats (such as MH12DE1433 or DL01CAB1234) as well as Bharat Series numbers (such as 22BH4821AA) are validated automatically.',
        },
        {
          q: 'Can I re-download my unlocked PDF report later?',
          a: 'Yes. Every unlocked report remains accessible in your User Dashboard under Reports so you can view details and download the PDF anytime.',
        },
        {
          q: 'What happens if my UPI payment is rejected or duplicated?',
          a: 'Duplicate active orders for the same lookup are blocked automatically. If a payment cannot be matched or requires reversal, admins record a clear reason and track any refund reference in your dashboard.',
        },
      ],
      contactHeading: 'Need Assistance with an Order or UTR?',
      contactSubtitle:
        'Share your Order ID or query below. Our verification support desk reviews every inquiry during working hours.',
    },
    vehicle: {
      title: 'RC Download — Vehicle Registration Report',
      subtitle:
        'Enter an Indian vehicle registration number to view a free masked preview before unlocking and downloading the complete RC PDF report.',
      inputLabel: 'Vehicle Registration Number',
      placeholder: 'e.g. MH12DE1433 or 22BH4821AA',
      button: 'Check RC Preview',
      previewTitle: 'Free Masked RC Preview',
      lockedHeading: 'Included in the Full Verified RC PDF',
      unlockCta: 'Unlock RC Download',
      demoHelper: 'Sandbox Demo test numbers:',
    },
    dl: {
      title: 'DL Download — Driving Licence Report',
      subtitle:
        'Enter the Indian Driving Licence number and holder date of birth to inspect a free masked preview before unlocking your DL PDF report.',
      dlLabel: 'Driving Licence Number',
      dlPlaceholder: 'e.g. DL0420180012345',
      dobLabel: 'Date of Birth',
      button: 'Check DL Preview',
      previewTitle: 'Free Masked DL Preview',
      lockedHeading: 'Included in the Full Verified DL PDF',
      unlockCta: 'Unlock DL Download',
      demoHelper: 'Sandbox Demo test licences:',
    },
    payment: {
      title: 'Complete UPI Payment & Submit UTR',
      subtitle:
        'Scan the UPI QR code below using any Indian UPI app (BHIM, Google Pay, PhonePe, Paytm), pay the exact amount, and submit your UTR reference for verification.',
      orderSummary: 'Order Summary',
      scanHeading: 'Scan Personal UPI QR Code',
      exactAmountLabel: 'Exact Payable Amount',
      upiIdLabel: 'UPI ID',
      utrLabel: 'UTR / UPI Transaction Reference Number',
      utrPlaceholder: 'Enter 12-digit UTR (e.g. 421893047512)',
      screenshotLabel: 'Optional Payment Screenshot (PNG / JPG, max 4 MB)',
      submitBtn: 'Submit UTR for Manual Verification',
      verificationWarning:
        'Submitting a UTR or screenshot does not automatically unlock the report. An administrator verifies the credit in the UPI statement before unlocking your PDF report.',
      pendingTitle: 'Payment Submitted — Awaiting Admin Verification',
      pendingDesc:
        'Your UTR has been logged securely. Once our admin verifies the UPI credit, your full report will unlock automatically on this page and in your Dashboard.',
      approvedTitle: 'Payment Verified — Report Unlocked',
      approvedDesc: 'Your payment has been verified. You can now inspect and download your complete PDF report.',
      rejectedTitle: 'Payment Verification Rejected',
    },
    dashboard: {
      title: 'Customer Dashboard',
      subtitle: 'Track your verification orders, UPI payment verification status, unlocked PDF reports, and search history.',
      tabs: {
        orders: 'Orders',
        reports: 'Unlocked Reports',
        payments: 'Payments',
        history: 'Search History',
        profile: 'Profile',
        support: 'Support',
      },
    },
    auth: {
      title: 'Welcome to VahanJankari',
      subtitle: 'Sign in or create an account using Email & Password or Google to create orders, submit UTRs, and download PDF reports.',
      googleBtn: 'Continue with Google',
    },
  },
  hi: {
    brandName: 'VahanJankari',
    nav: {
      home: 'होम',
      vehicleCheck: 'RC डाउनलोड',
      dlCheck: 'DL डाउनलोड',
      dashboard: 'डैशबोर्ड',
      admin: 'एडमिन',
      signIn: 'लॉगिन / साइनअप',
      signOut: 'लॉगआउट',
    },
    common: {
      demoBanner:
        'सैंडबॉक्स डेमो मोड — सुरक्षित परीक्षण के लिए केवल निर्धारित सैंपल टेस्ट नंबर सक्रिय हैं। किसी भी वास्तविक नागरिक का डेटा मनगढ़ंत नहीं बनाया जाता।',
      productionBanner: '',
      loading: 'विवरण की जांच की जा रही है...',
      search: 'अभी जांचें',
      tryAgain: 'नई खोज करें',
      copy: 'कॉपी करें',
      copied: 'कॉपी हुआ',
      downloadPdf: 'PDF रिपोर्ट डाउनलोड करें',
      viewReport: 'पूरी रिपोर्ट देखें',
      thirdPartyNoticeTitle: 'स्वतंत्र निजी सूचना सेवा',
      thirdPartyNoticeBody:
        'vahanjankari एक निजी सूचना सेवा है। हम MoRTH, Parivahan, किसी भी RTO या किसी भी सरकारी संस्था से संबद्ध, समर्थित या जुड़े हुए नहीं हैं। डेटा अधिकृत थर्ड-पार्टी प्रदाताओं से प्राप्त किया जाता है।',
    },
    home: {
      heroKicker: 'भारतीय वाहन एवं लाइसेंस सत्यापन पोर्टल · English & हिंदी',
      heroTitle: 'RC और DL की सटीक जांच करें और संपूर्ण PDF रिपोर्ट डाउनलोड करें',
      heroSubtitle:
        'भुगतान से पहले निःशुल्क प्रीव्यू देखें। सत्यापित ₹40 UPI भुगतान के बाद बीमा, PUC, फिटनेस और वैधता विवरण सहित पूरी PDF रिपोर्ट डाउनलोड करें।',
      primaryCta: 'RC डाउनलोड',
      secondaryCta: 'DL डाउनलोड',
      servicesHeading: 'दो प्रमुख सत्यापन एवं डाउनलोड सेवाएं',
      servicesSubheading:
        'निःशुल्क प्रीव्यू देखने के लिए पंजीकरण संख्या या लाइसेंस नंबर दर्ज करें—प्रीव्यू के लिए लॉगिन आवश्यक नहीं है।',
      vehicleCardTitle: 'RC डाउनलोड और वाहन जांच',
      vehicleCardDesc:
        'पंजीकरण स्थिति, निर्माता और मॉडल, ईंधन प्रकार, वाहन श्रेणी, RTO जानकारी, बीमा, PUC, फिटनेस और रोड टैक्स जांचें तथा RC PDF रिपोर्ट डाउनलोड करें।',
      vehicleCardCta: 'RC डाउनलोड खोलें',
      dlCardTitle: 'DL डाउनलोड और लाइसेंस जांच',
      dlCardDesc:
        'लाइसेंस की वर्तमान स्थिति, जारी करने वाला RTO, अधिकृत वाहन श्रेणियां (MCWG, LMV, TRANS) और वैधता अवधि जांचें तथा DL PDF रिपोर्ट डाउनलोड करें।',
      dlCardCta: 'DL डाउनलोड खोलें',
      freePreviewHeading: 'निःशुल्क प्रीव्यू में क्या दिखाई देता है',
      freePreviewBody:
        'भुगतान करने से पहले यह सुनिश्चित करें कि रिकॉर्ड उपलब्ध है और सही वाहन या लाइसेंस से मेल खाता है। संवेदनशील जानकारी गोपनीयता के लिए छिपी रहती है।',
      freePreviewPoints: [
        'सामान्य राज्य RTO और भारत सीरीज़ (BH) दोनों नंबरों की त्वरित जांच',
        'वाहन निर्माता, मॉडल, ईंधन प्रकार, वाहन श्रेणी और पंजीकरण RTO दिखाई देता है',
        'गोपनीयता के लिए मालिक का नाम और चेसिस नंबर आंशिक रूप से छिपा रहता है',
        'निःशुल्क प्रीव्यू देखने के लिए पहले से लॉगिन की आवश्यकता नहीं',
      ],
      pricingHeading: 'पारदर्शी प्रति-रिपोर्ट शुल्क',
      pricingSubheading: 'कोई मासिक सदस्यता या छिपा शुल्क नहीं। केवल पूरी PDF रिपोर्ट अनलॉक करने पर भुगतान करें।',
      freeTierTitle: 'निःशुल्क प्रीव्यू',
      freeTierAudience: 'त्वरित RC या DL पुष्टि के लिए',
      fullTierTitle: 'संपूर्ण सत्यापित PDF रिपोर्ट',
      fullTierAudience: 'खरीदारों, फ्लीट जांच और दस्तावेज़ सत्यापन के लिए',
      howItWorksHeading: 'वाहन सत्यापन और सुरक्षित भुगतान की प्रक्रिया',
      steps: [
        {
          num: '01.',
          title: 'निःशुल्क प्रीव्यू खोजें और जांचें',
          desc: 'रिकॉर्ड की उपलब्धता जांचने और निःशुल्क प्रीव्यू देखने के लिए भारतीय वाहन पंजीकरण संख्या या DL नंबर व जन्मतिथि (जहाँ आवश्यक हो) दर्ज करें।',
        },
        {
          num: '02.',
          title: 'लॉगिन करें और यूनिक ऑर्डर बनाएं',
          desc: 'यूनिक और ट्रैक करने योग्य ऑर्डर ID बनाने के लिए अपने ईमेल व पासवर्ड या Google खाते से लॉगिन करें।',
        },
        {
          num: '03.',
          title: 'Cashfree के माध्यम से सुरक्षित भुगतान करें',
          desc: 'UPI, QR कोड या अन्य उपलब्ध भुगतान तरीकों से Cashfree के ज़रिए सुरक्षित भुगतान करें। आपका भुगतान अपने-आप सत्यापित होता है।',
        },
        {
          num: '04.',
          title: 'स्वचालित सत्यापन और PDF डाउनलोड',
          desc: 'Cashfree द्वारा भुगतान की पुष्टि होते ही आपका ऑर्डर अपने-आप अपडेट हो जाता है और पूरी PDF रिपोर्ट आपके डैशबोर्ड में डाउनलोड के लिए उपलब्ध हो जाती है।',
        },
      ],
      faqHeading: 'अक्सर पूछे जाने वाले प्रश्न',
      faqs: [
        {
          q: 'क्या VahanJankari एक सरकारी वेबसाइट है?',
          a: 'नहीं। VahanJankari एक स्वतंत्र थर्ड-पार्टी सूचना पोर्टल है। हर PDF रिपोर्ट पर स्पष्ट लिखा होता है कि यह आधिकारिक सरकारी दस्तावेज़ नहीं है।',
        },
        {
          q: 'UTR सबमिट करने के बाद ऑर्डर "सत्यापन लंबित" क्यों दिखता है?',
          a: 'धोखाधड़ी रोकने के लिए UTR या स्क्रीनशॉट को अपने-आप सफल भुगतान नहीं माना जाता। एडमिन द्वारा UPI स्टेटमेंट में भुगतान की पुष्टि के बाद ही रिपोर्ट अनलॉक होती है।',
        },
        {
          q: 'कौन से वाहन नंबर प्रारूप समर्थित हैं?',
          a: 'सभी भारतीय राज्य RTO नंबर (जैसे MH12DE1433) और भारत सीरीज़ (BH) नंबर (जैसे 22BH4821AA) मान्य हैं।',
        },
        {
          q: 'क्या मैं अपनी अनलॉक रिपोर्ट दोबारा डाउनलोड कर सकता हूँ?',
          a: 'हाँ, आपकी सभी अनलॉक रिपोर्ट्स यूज़र डैशबोर्ड में सुरक्षित रहती हैं और आप उन्हें कभी भी PDF में डाउनलोड कर सकते हैं।',
        },
        {
          q: 'यदि भुगतान अस्वीकार या डुप्लिकेट हो जाए तो क्या होगा?',
          a: 'समान खोज के लिए डुप्लिकेट सक्रिय ऑर्डर अपने-आप रोके जाते हैं। अस्वीकृति या रिफंड की स्थिति में कारण और रिफंड संदर्भ डैशबोर्ड में दिखाई देता है।',
        },
      ],
      contactHeading: 'ऑर्डर या UTR सहायता चाहिए?',
      contactSubtitle: 'अपना ऑर्डर ID या प्रश्न नीचे भेजें। हमारी सहायता टीम कार्य घंटों में उत्तर देती है।',
    },
    vehicle: {
      title: 'RC डाउनलोड — वाहन पंजीकरण रिपोर्ट',
      subtitle: 'पूरी RC PDF रिपोर्ट अनलॉक करने से पहले निःशुल्क प्रीव्यू देखने के लिए भारतीय वाहन पंजीकरण संख्या दर्ज करें।',
      inputLabel: 'वाहन पंजीकरण संख्या',
      placeholder: 'जैसे MH12DE1433 या 22BH4821AA',
      button: 'RC प्रीव्यू देखें',
      previewTitle: 'निःशुल्क RC प्रीव्यू (संवेदनशील विवरण छिपे)',
      lockedHeading: 'संपूर्ण सत्यापित RC PDF रिपोर्ट में शामिल विवरण',
      unlockCta: 'RC डाउनलोड अनलॉक करें',
      demoHelper: 'सैंडबॉक्स डेमो टेस्ट नंबर:',
    },
    dl: {
      title: 'DL डाउनलोड — ड्राइविंग लाइसेंस रिपोर्ट',
      subtitle: 'निःशुल्क प्रीव्यू देखने के लिए ड्राइविंग लाइसेंस नंबर और जन्मतिथि दर्ज करें।',
      dlLabel: 'ड्राइविंग लाइसेंस नंबर',
      dlPlaceholder: 'जैसे DL0420180012345',
      dobLabel: 'जन्मतिथि (DOB)',
      button: 'DL प्रीव्यू देखें',
      previewTitle: 'निःशुल्क DL प्रीव्यू',
      lockedHeading: 'संपूर्ण सत्यापित DL PDF रिपोर्ट में शामिल विवरण',
      unlockCta: 'DL डाउनलोड अनलॉक करें',
      demoHelper: 'सैंडबॉक्स डेमो टेस्ट लाइसेंस:',
    },
    payment: {
      title: 'UPI भुगतान पूरा करें और UTR दर्ज करें',
      subtitle:
        'किसी भी UPI ऐप (BHIM, Google Pay, PhonePe, Paytm) से QR स्कैन कर सटीक राशि भेजें और सत्यापन के लिए UTR नंबर दर्ज करें।',
      orderSummary: 'ऑर्डर विवरण',
      scanHeading: 'व्यक्तिगत UPI QR कोड स्कैन करें',
      exactAmountLabel: 'सटीक देय राशि',
      upiIdLabel: 'UPI ID',
      utrLabel: 'UTR / ट्रांज़ैक्शन संदर्भ संख्या',
      utrPlaceholder: '12-अंकों का UTR दर्ज करें (जैसे 421893047512)',
      screenshotLabel: 'वैकल्पिक भुगतान स्क्रीनशॉट (PNG / JPG, अधिकतम 4 MB)',
      submitBtn: 'सत्यापन के लिए UTR सबमिट करें',
      verificationWarning:
        'केवल UTR या स्क्रीनशॉट अपलोड करने से रिपोर्ट अनलॉक नहीं होती। एडमिन द्वारा भुगतान की पुष्टि के बाद ही PDF रिपोर्ट उपलब्ध होगी।',
      pendingTitle: 'भुगतान सबमिट — एडमिन सत्यापन लंबित',
      pendingDesc:
        'आपका UTR सुरक्षित रूप से दर्ज हो गया है। एडमिन सत्यापन के तुरंत बाद आपकी पूरी रिपोर्ट यहां और डैशबोर्ड में अनलॉक हो जाएगी।',
      approvedTitle: 'भुगतान सत्यापित — रिपोर्ट अनलॉक',
      approvedDesc: 'आपका भुगतान सत्यापित हो चुका है। अब आप पूरी PDF रिपोर्ट देख और डाउनलोड कर सकते हैं।',
      rejectedTitle: 'भुगतान सत्यापन अस्वीकार',
    },
    dashboard: {
      title: 'ग्राहक डैशबोर्ड',
      subtitle: 'अपने ऑर्डर, UPI भुगतान स्थिति, अनलॉक PDF रिपोर्ट और खोज इतिहास को एक जगह प्रबंधित करें।',
      tabs: {
        orders: 'ऑर्डर',
        reports: 'अनलॉक रिपोर्ट्स',
        payments: 'भुगतान',
        history: 'खोज इतिहास',
        profile: 'प्रोफ़ाइल',
        support: 'सहायता',
      },
    },
    auth: {
      title: 'VahanJankari में आपका स्वागत है',
      subtitle: 'ऑर्डर बनाने, UTR सबमिट करने और अनलॉक PDF रिपोर्ट डाउनलोड करने के लिए ईमेल या Google से लॉगिन करें।',
      googleBtn: 'Google से जारी रखें',
    },
  },
};
