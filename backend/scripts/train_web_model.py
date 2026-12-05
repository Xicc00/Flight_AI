# train_web_model.py — trains the compact random forest used by the Flight Booking Conversion Assistant
# and exports it as forest.json (thesis pipeline: purchase_lead <= 365, 80/20 stratified split, random_state=42;
# routes and markets encoded as smoothed past booking rates, thesis formula 4-4).
# Usage: python train_web_model.py customer_booking.csv forest.json
import json, sys, numpy as np, pandas as pd
from sklearn.ensemble import RandomForestClassifier
from sklearn.model_selection import train_test_split
from sklearn.metrics import roc_auc_score

src, out = sys.argv[1], sys.argv[2]
df = pd.read_csv(src, encoding='latin-1')
df = df[df.purchase_lead <= 365].reset_index(drop=True)          # same cleaning as the thesis
y = df.booking_complete.values
DAYS = ['Mon','Tue','Wed','Thu','Fri','Sat','Sun']
tr_idx, te_idx = train_test_split(np.arange(len(df)), test_size=0.2, random_state=42, stratify=y)
prior = y[tr_idx].mean(); A = 20.0
def smooth(col):   # thesis formula (4-4): (C_i + a*P) / (N_i + a), fitted on the training split only
    g = df.iloc[tr_idx].groupby(col).booking_complete.agg(['sum','count'])
    return {k: float((r['sum'] + A*prior)/(r['count'] + A)) for k, r in g.iterrows()}
route_rate, origin_rate = smooth('route'), smooth('booking_origin')
FEATS = ['num_passengers','is_mobile','trip_roundtrip','purchase_lead','length_of_stay','flight_hour',
         'flight_day_num','is_weekend','route_rate','origin_rate','wants_extra_baggage',
         'wants_preferred_seat','wants_in_flight_meals','flight_duration']
def featurize(d):
    X = pd.DataFrame({
        'num_passengers': d.num_passengers, 'is_mobile': (d.sales_channel=='Mobile').astype(int),
        'trip_roundtrip': (d.trip_type=='RoundTrip').astype(int), 'purchase_lead': d.purchase_lead,
        'length_of_stay': d.length_of_stay, 'flight_hour': d.flight_hour,
        'flight_day_num': d.flight_day.map({k:i for i,k in enumerate(DAYS)}).fillna(-1),
        'is_weekend': d.flight_day.isin(['Sat','Sun']).astype(int),
        'route_rate': d.route.map(route_rate).fillna(prior), 'origin_rate': d.booking_origin.map(origin_rate).fillna(prior),
        'wants_extra_baggage': d.wants_extra_baggage, 'wants_preferred_seat': d.wants_preferred_seat,
        'wants_in_flight_meals': d.wants_in_flight_meals, 'flight_duration': d.flight_duration})
    return X[FEATS].astype(float)
X = featurize(df)
rf = RandomForestClassifier(n_estimators=40, max_depth=8, min_samples_leaf=25, max_features='sqrt',
                            class_weight='balanced_subsample', random_state=42, n_jobs=-1)
rf.fit(X.iloc[tr_idx], y[tr_idx])
p = rf.predict_proba(X.iloc[te_idx])[:,1]; yt = y[te_idx]
order = np.argsort(-p); k = int(len(p)*0.2)
auc = roc_auc_score(yt, p); p20 = yt[order[:k]].mean()
dec = [float(yt[order[i*len(p)//10:(i+1)*len(p)//10]].mean()) for i in range(10)]
print(f'test n={len(yt)} base={yt.mean():.4f} AUC={auc:.4f} P@20={p20:.4f} deciles={np.round(dec,3)}')
trees=[]
for est in rf.estimators_:
    t = est.tree_; v = t.value[:,0,:]; v = v[:,1]/v.sum(1)
    trees.append({'f':t.feature.tolist(),'t':[float(x) for x in t.threshold],
                  'l':t.children_left.tolist(),'r':t.children_right.tolist(),'v':[round(float(x),6) for x in v]})
model = {'name':'Compact random forest (web demo)','features':FEATS,'days':DAYS,'prior':prior,
  'route_rate':route_rate,'origin_rate':origin_rate,
  'metrics':{'test_rows':int(len(yt)),'test_base_rate':round(float(yt.mean()),4),'auc':round(float(auc),4),
             'top20_booking_rate':round(float(p20),4),'decile_rates':[round(d,4) for d in dec]},
  'params':{'n_estimators':40,'max_depth':8,'min_samples_leaf':25,'class_weight':'balanced_subsample','split':'80/20 stratified, random_state=42','cleaning':'purchase_lead <= 365'},
  'trees':trees}
json.dump(model, open(out,'w'), separators=(',',':'))
import os; print('nodes', sum(len(t['f']) for t in trees), 'size KB', os.path.getsize(out)//1024)
