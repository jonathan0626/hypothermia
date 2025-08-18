from flask import Flask, render_template, request, jsonify
import math, datetime

app = Flask(__name__, static_folder="static", template_folder="templates")

# 核心計算函數
def predict_hypothermia(M, Wkg, Wshould, Tbag, kbag, epsi, T0, Tenv_C, Vwind, start_dt):
    rho, c = 1000, 3500
    sigma = 5.670374419e-8
    r1, r2 = Wshould / 2, Wshould / 2 + Tbag
    Vhuman = math.pi * r1**2 * M
    C_human = rho * Vhuman * c
    BSA = 0.007184 * (100*M)**0.725 * Wkg**0.425
    Pgen = 58.2 * BSA
    R_cond = math.log(r2 / r1) / (2 * math.pi * M * kbag)

    if Vwind <= 0:
        h_conv = 0
    else:
        h_conv = 10.45 - Vwind + 10 * math.sqrt(Vwind)

    TenvK = Tenv_C + 273.15
    T0K = T0 + 273.15
    h_rad = 4 * epsi * sigma * ((T0K + TenvK) / 2) ** 3

    temps, times = [], []
    T = T0K
    t_loss = None
    for hour in range(0, 13):  # 預測 12 小時
        q_loss = (T - TenvK) * (1/(R_cond) + h_conv + h_rad) * BSA
        dT = (Pgen - q_loss) / C_human * 3600
        T += dT
        temps.append(round(T - 273.15, 2))
        times.append(hour)
        if T < 35 and t_loss is None:
            t_loss = hour
    flag8 = (t_loss is None or t_loss > 8)
    return {"temps": temps, "times": times, "flag8": flag8, "t_loss": t_loss}

@app.route("/")
def index():
    return render_template("hypothermia.html")

@app.route("/predict_hypo", methods=["POST"])
def predict():
    data = request.json
    result = predict_hypothermia(
        M=data.get("M", 1.7),
        Wkg=data.get("Wkg", 65),
        Wshould=data.get("Wshould", 0.4),
        Tbag=data.get("Tbag", 0.05),
        kbag=data.get("kbag", 0.06),
        epsi=data.get("epsi", 0.9),
        T0=data.get("T0", 37),
        Tenv_C=data.get("Tenv_C", 10),
        Vwind=data.get("Vwind", 0),
        start_dt=datetime.datetime.now()
    )
    return jsonify(result)

if __name__ == "__main__":
    app.run(debug=True)
