#!/usr/bin/env python3
"""
Quick test to check what fields are returned by admin users endpoint
"""

import requests
import json

# Configuration
BASE_URL = "https://transport-jobs-2--51k6g4le.preview.emergentagent.com/api"
ADMIN_CREDENTIALS = {
    "email": "moverinfo1@gmail.com",
    "password": "QA96LYnQizfV@NY"
}

def test_admin_users_fields():
    # Login first
    session = requests.Session()
    session.headers.update({
        'Content-Type': 'application/json',
        'Accept': 'application/json'
    })
    
    # Admin login
    response = session.post(f"{BASE_URL}/auth/admin/login", json=ADMIN_CREDENTIALS)
    if response.status_code != 200:
        print(f"Login failed: {response.text}")
        return
    
    token = response.json()['token']
    session.headers.update({'Authorization': f'Bearer {token}'})
    
    # Get users
    response = session.get(f"{BASE_URL}/admin/users")
    if response.status_code != 200:
        print(f"Admin users failed: {response.text}")
        return
    
    users = response.json()
    print(f"Found {len(users)} users")
    
    if users:
        print("\nFirst user fields:")
        for key, value in users[0].items():
            print(f"  {key}: {value}")
        
        print(f"\nAll user fields: {list(users[0].keys())}")
        
        # Check if phone field exists but is None/empty
        phone_values = [u.get('phone') for u in users]
        print(f"\nPhone values: {phone_values}")

if __name__ == "__main__":
    test_admin_users_fields()