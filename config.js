// ============================================================
//  إعدادات النظام — غيّر من هنا بدون المساس ببقية الكود
// ============================================================
export const CONFIG = {
  // نفس مشروع Firebase القديم (نفس الداتا بالظبط)
  firebase: {
    apiKey: "AIzaSyCtJUVNr5iqadfwSpOd4sTrS0mrreHJJSk",
    authDomain: "odafactory-5.firebaseapp.com",
    projectId: "odafactory-5",
    storageBucket: "odafactory-5.firebasestorage.app",
    messagingSenderId: "925340298374",
    appId: "1:925340298374:web:0b5ba55daedb1f22be3507",
    databaseURL: "https://odafactory-5-default-rtdb.firebaseio.com"
  },

  // مسارات الداتا (نفس المسارات القديمة)
  paths: { employees: "employees_2027", requests: "requests_2027", audit: "audit_2027" },

  // حسابات الدخول: المستخدم يكتب كلمة المرور فقط، والإيميل ثابت هنا.
  // لازم تنشئ الثلاث حسابات دول في Firebase > Authentication (راجع ملف الخطوات)
  emails: {
    supervisor: "supervisor@oda5-leaves.app",
    head:       "head@oda5-leaves.app",
    admin:      "admin@oda5-leaves.app"
  },

  // قائمة المشرفين اللي بتظهر في صفحة طلبات المشرف
  supervisors: ["محمد سعيد محمدي", "محمد عصمت زينهم", "عمر فتحي كمال", "محمد صلاح صميده"],

  // عاملين طلباتهم تروح لرئيس القسم مباشرة (بدون مشرف)
  // ملحوظة: لو غيرت القايمة دي لازم تعدّل نفس الرقم في قواعد قاعدة البيانات (database.rules.json)
  directToHead: ["779"],

  // أنواع الإجازات كما كانت بالضبط
  leaveTypes: [
    { value: "إجازة عارضة",  label: "إجازة عارضة (حد أقصى 7 أيام)" },
    { value: "إجازة سنوية",  label: "إجازة سنوية (حد أقصى 5 أيام)" },
    { value: "إجازة اعتيادي", label: "إجازة اعتيادي (من الباقي)" },
    { value: "مرحل",          label: "مرحل (من السنة السابقة)" },
    { value: "نصف يوم",       label: "نصف يوم (0.5 يوم)" },
    { value: "إذن ساعتين",    label: "إذن ساعتين آخر اليوم" },
    { value: "إجازة مرضية",   label: "إجازة مرضية" },
    { value: "إجازة زواج",    label: "إجازة زواج" },
    { value: "إجازة وفاة",    label: "إجازة وفاة" }
  ],

  // أنواع لا تُخصم من أي رصيد
  noDeductTypes: ["إذن ساعتين", "إجازة زواج", "إجازة وفاة", "إجازة مرضية"],

  // تنبيه (مش منع) لو الطلب الواحد تعدى الحد ده
  maxDaysWarn: { "إجازة عارضة": 7, "إجازة سنوية": 5 },

  // أنواع من يوم واحد (تاريخ النهاية = البداية)
  singleDayTypes: ["نصف يوم", "إذن ساعتين"]
};
